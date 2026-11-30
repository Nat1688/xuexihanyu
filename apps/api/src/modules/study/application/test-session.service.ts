/**
 * M7 — configurable Test orchestration (research 05 Part A/B, 08 Part B/C).
 *
 * Lifecycle:
 *   - ACTIVE: every question is issued up front with a frozen answer policy, and
 *     the learner saves drafts. No key, verdict or expected answer is ever
 *     returned while the Test is not FINALIZED.
 *   - submit(token):
 *       1. compare-and-set ACTIVE → FINALIZING with the single effective token
 *          (the same token resumes, a different token gets 409);
 *       2. each question without a submission is graded from its snapshot.
 *          Unanswered = incorrect with feedback UNANSWERED and NO evidence.
 *          Answered = a submission plus evidence through the shared
 *          SubmissionPipeline (context ASSESSMENT, activity TEST). This step is
 *          idempotent and repeated by any retry with the same token;
 *       3. FINALIZED.
 *   - An expired ACTIVE Test is finalized automatically with its drafts the next
 *     time it is read, using a server-derived token.
 *   - The score is DERIVED from the stored submissions and policy weights.
 */
import { randomUUID } from 'node:crypto';

import { ContentValidationError } from '../../content/domain/content-errors';
import {
  acceptedAnswersFor,
  buildAnswerPolicy,
  type PolicyField,
  evaluateWithPolicy,
  parseAnswerPolicy,
  questionFieldOf,
  answerFieldOf,
  type ExerciseInstance,
} from '../../exercise/domain';
import { type ExerciseService } from '../../exercise/application/exercise-service';
import { type SubmissionPipeline } from '../../student/application/submission-pipeline';
import {
  type AnswerSessionRecord,
  type AnswerSessionRepository,
  type StudentContentReader,
} from '../../student/application/student-ports';
import {
  StudentAlreadyAnsweredError,
  StudentForbiddenError,
  StudentInvalidAnswerError,
  StudentInvalidTokenError,
  StudentNoContentError,
  StudentSessionExpiredError,
  StudentSessionNotFoundError,
} from '../../student/domain';
import { isValidSubmissionToken } from '../../student/domain/submission-token';
import {
  expiryToken,
  finalizeSubmissionToken,
  parseTestConfig,
  planTest,
  scoreTest,
  TEST_LIMITS,
  TestConfigError,
  type TestConfig,
  type TestScore,
} from '../domain/test-policy';
import { type PrismaStudySessionRepository } from '../infrastructure/prisma-study-session.repository';
import {
  type NewTestQuestion,
  type PrismaTestSessionRepository,
  type TestQuestionRecord,
} from '../infrastructure/prisma-test-session.repository';

export interface TestActor {
  readonly publicId: string;
  readonly roles: readonly string[];
}

export interface TestQuestionView {
  readonly questionPublicId: string;
  readonly position: number;
  readonly mode: string;
  readonly format: string;
  readonly prompt: string;
  readonly options: readonly string[] | null;
  readonly draft: string | null;
}

export interface TestResultQuestionView {
  readonly questionPublicId: string;
  readonly position: number;
  readonly prompt: string;
  readonly format: string;
  readonly submitted: string;
  readonly expected: string;
  readonly correct: boolean;
  readonly feedback: string;
}

export interface TestView {
  readonly sessionPublicId: string;
  readonly lessonPublicId: string;
  readonly assignmentPublicId: string | null;
  readonly status: string;
  readonly expiresAt: Date;
  readonly config: TestConfig;
  readonly questions: readonly TestQuestionView[];
  /** Only when FINALIZED. */
  readonly result: {
    readonly score: TestScore;
    readonly questions: readonly TestResultQuestionView[];
  } | null;
}

export interface TestSessionServiceDeps {
  readonly tests: PrismaTestSessionRepository;
  readonly studies: PrismaStudySessionRepository;
  readonly content: StudentContentReader;
  readonly exercises: ExerciseService;
  readonly answers: AnswerSessionRepository;
  readonly pipeline: SubmissionPipeline;
  readonly newPublicId?: () => string;
  /**
   * Told when a stuck practice Test could not be finished at the next start (the
   * new attempt goes ahead). Receives only the Test id and the error's class name,
   * never answers or other student content.
   */
  readonly onStuckTestFailure?: (testPublicId: string, errorName: string) => void;
}

function reconstruct(question: AnswerSessionRecord): ExerciseInstance {
  return {
    definition: {
      learningItemPublicId: question.learningItemPublicId,
      mode: question.mode,
      format: question.format,
    },
    learningItemPublicId: question.learningItemPublicId,
    mode: question.mode,
    format: question.format,
    questionField: questionFieldOf(question.mode),
    prompt: question.prompt,
    options: question.options,
    answer: question.answerKey,
  };
}

export class TestSessionService {
  constructor(private readonly deps: TestSessionServiceDeps) {}

  private id(): string {
    return this.deps.newPublicId ? this.deps.newPublicId() : randomUUID();
  }

  private assertStudent(actor: TestActor): void {
    if (!actor.roles.includes('STUDENT')) throw new StudentForbiddenError();
  }

  async startTest(
    actor: TestActor,
    lessonPublicId: string,
    now: Date,
    assignmentPublicId: string | null = null,
    requestedConfig?: unknown,
  ): Promise<TestView> {
    this.assertStudent(actor);
    let rawConfig: unknown = requestedConfig;
    if (assignmentPublicId !== null) {
      const assignment = await this.deps.studies.findAssignmentForStudent(
        assignmentPublicId,
        actor.publicId,
      );
      if (
        !assignment ||
        assignment.activityKind !== 'TEST' ||
        assignment.lessonPublicId !== lessonPublicId
      ) {
        throw new StudentSessionNotFoundError();
      }
      // An assignment is ONE Test: reopening it shows that Test (its result, or the
      // expiry grading of its drafts), never a fresh attempt.
      const existing = await this.deps.tests.findAssignedTest(actor.publicId, assignmentPublicId);
      if (existing) return this.getTest(actor, existing, now);
      // The teacher's configuration wins; the student cannot change an assigned Test.
      rawConfig = assignment.activityConfig ?? undefined;
    } else {
      await this.finishStuckPractice(actor, lessonPublicId, now);
    }
    let config: TestConfig;
    try {
      config = parseTestConfig(rawConfig);
    } catch (error) {
      if (error instanceof TestConfigError)
        throw new StudentInvalidAnswerError('Invalid Test configuration');
      throw error;
    }
    const items = await this.deps.content.listPublishedLessonItems(lessonPublicId, actor.publicId);
    if (!items) throw new StudentSessionNotFoundError();
    const eligible = items.filter(
      (item) =>
        item.simplified?.trim() &&
        item.meaning?.trim() &&
        (config.typingMode !== 'ZH_TO_PINYIN' ||
          !config.formats.includes('TYPING') ||
          item.pinyin?.trim()),
    );
    // M8: targeted review restricts the Test to the teacher's focus items.
    const focus = config.focusItemIds ? new Set(config.focusItemIds) : null;
    const targeted = focus ? eligible.filter((i) => focus.has(i.learningItemPublicId)) : eligible;
    if (!targeted.length) throw new StudentNoContentError();

    const publicId = this.id();
    const plan = planTest(
      targeted.map((i) => i.learningItemPublicId),
      config,
      publicId,
    );
    const sources = await this.deps.tests.gradingSources(plan.map((p) => p.itemId));
    const batches = new Map<string, Map<string, ExerciseInstance>>();
    for (const combo of new Set(plan.map((p) => `${p.mode}|${p.format}`))) {
      const [mode, format] = combo.split('|') as [
        ExerciseInstance['mode'],
        ExerciseInstance['format'],
      ];
      const batch = await this.deps.exercises.generate({
        lessonPublicId,
        mode,
        format,
        limit: items.length,
        distractors: 3,
        seed: `${publicId}:${combo}`,
      });
      batches.set(combo, new Map(batch.instances.map((i) => [i.learningItemPublicId, i])));
    }
    const questions: NewTestQuestion[] = [];
    for (const p of plan) {
      const instance = batches.get(`${p.mode}|${p.format}`)?.get(p.itemId);
      if (!instance) continue;
      const source = sources.get(p.itemId);
      const field = answerFieldOf(instance.mode) as PolicyField;
      let policy;
      try {
        policy = buildAnswerPolicy({
          field,
          answerKey: instance.answer,
          accepted:
            instance.format === 'TYPING'
              ? acceptedAnswersFor(source?.acceptedAnswers, field)
              : undefined,
          traditional: source?.traditional ?? null,
          script: config.script,
        });
      } catch (error) {
        // Malformed item data never blocks the Test: fall back to the key alone.
        if (!(error instanceof ContentValidationError)) throw error;
        policy = buildAnswerPolicy({
          field,
          answerKey: instance.answer,
          traditional: source?.traditional ?? null,
          script: config.script,
        });
      }
      questions.push({
        publicId: this.id(),
        position: questions.length,
        learningItemPublicId: p.itemId,
        mode: instance.mode,
        format: instance.format,
        prompt: instance.prompt,
        options: instance.options,
        answerKey: instance.answer,
        answerPolicy: policy as never,
      });
    }
    if (!questions.length) throw new StudentNoContentError();

    const record = await this.deps.tests.resumeOrCreateTest(
      {
        publicId,
        actorPublicId: actor.publicId,
        lessonPublicId,
        kind: 'TEST',
        config: config as never,
        itemSnapshot: questions.map((q) => q.learningItemPublicId),
        seed: publicId,
        state: { version: 1 } as never,
        expiresAt: new Date(now.getTime() + TEST_LIMITS.sessionTtlMs),
        assignmentPublicId,
      },
      questions,
      now,
    );
    return this.getTest(actor, record.publicId, now);
  }

  /**
   * A practice Test whose submit failed part way stays FINALIZING, and starting
   * practice again creates a new Test, so nothing would reopen it. Before that,
   * finish its grading with its stored token (idempotent), so the drafts the
   * student submitted are graded exactly once. A grading failure here does not
   * block the new attempt: the stuck Test is simply left for the next start.
   */
  private async finishStuckPractice(
    actor: TestActor,
    lessonPublicId: string,
    now: Date,
  ): Promise<void> {
    const stuck = await this.deps.tests.findStuckPracticeTests(actor.publicId, lessonPublicId);
    for (const publicId of stuck) {
      try {
        await this.getTest(actor, publicId, now);
      } catch (error) {
        // Left FINALIZING and retried on the next start; reported so a Test that
        // keeps failing is visible to operators. Reporting never blocks the start.
        try {
          this.deps.onStuckTestFailure?.(
            publicId,
            error instanceof Error ? error.constructor.name : 'UnknownError',
          );
        } catch {
          // The report itself failed (e.g. the log sink); the new attempt goes ahead.
        }
      }
    }
  }

  async getTest(actor: TestActor, publicId: string, now: Date): Promise<TestView> {
    this.assertStudent(actor);
    let record = await this.deps.tests.findTest(publicId, actor.publicId);
    if (!record) throw new StudentSessionNotFoundError();
    const expiredToken = expiryToken(publicId);
    if (record.status === 'ACTIVE' && record.expiresAt.getTime() <= now.getTime()) {
      // Expiry policy: finalize with the drafts as they are.
      await this.finalize(actor, publicId, expiredToken, now);
      record = (await this.deps.tests.findTest(publicId, actor.publicId))!;
    } else if (record.status === 'FINALIZING') {
      // An interrupted finalization (expiry, or a submit whose request failed part
      // way) is resumed with the token it started with, so it completes from any
      // tab or device: the stored token keeps grading idempotent.
      await this.finalize(actor, publicId, record.finalizeToken ?? expiredToken, now);
      record = (await this.deps.tests.findTest(publicId, actor.publicId))!;
    }
    const rows = await this.deps.tests.listQuestions(publicId, actor.publicId);
    const finalized = record.status === 'FINALIZED';
    return {
      sessionPublicId: record.publicId,
      lessonPublicId: record.lessonPublicId,
      assignmentPublicId: record.assignmentPublicId,
      status: record.status,
      expiresAt: record.expiresAt,
      config: parseTestConfig(record.config),
      questions: rows.map((r) => ({
        questionPublicId: r.question.publicId,
        position: r.position,
        mode: r.question.mode,
        format: r.question.format,
        prompt: r.question.prompt,
        options: r.question.options,
        draft: r.draftAnswer,
      })),
      result: finalized ? this.result(rows) : null,
    };
  }

  async saveDraft(
    actor: TestActor,
    publicId: string,
    questionPublicId: string,
    answer: unknown,
    now: Date,
  ): Promise<void> {
    this.assertStudent(actor);
    if (
      answer !== null &&
      (typeof answer !== 'string' || [...answer].length > TEST_LIMITS.draftMaxLength)
    )
      throw new StudentInvalidAnswerError();
    let value = typeof answer === 'string' && answer.trim() !== '' ? answer.normalize('NFC') : null;
    if (value !== null) {
      // A multiple-choice draft must be one of the offered options. Lesson text is
      // stored as authored (NFC or NFD), so compare both sides in NFC and keep the
      // offered option itself as the draft.
      const rows = await this.deps.tests.listQuestions(publicId, actor.publicId);
      const row = rows.find((r) => r.question.publicId === questionPublicId);
      if (!row) throw new StudentSessionNotFoundError();
      if (row.question.format === 'MULTIPLE_CHOICE') {
        const chosen = value;
        const option = (row.question.options ?? []).find((o) => o.normalize('NFC') === chosen);
        if (option === undefined) throw new StudentInvalidAnswerError();
        value = option;
      }
    }
    const outcome = await this.deps.tests.saveDraft(
      publicId,
      questionPublicId,
      actor.publicId,
      value,
      now,
    );
    if (outcome === 'NOT_FOUND') throw new StudentSessionNotFoundError();
    if (outcome === 'CLOSED')
      throw new StudentSessionExpiredError('This Test can no longer be changed');
  }

  async submit(actor: TestActor, publicId: string, token: unknown, now: Date): Promise<TestView> {
    this.assertStudent(actor);
    if (!isValidSubmissionToken(token)) throw new StudentInvalidTokenError();
    const record = await this.deps.tests.findTest(publicId, actor.publicId);
    if (!record) throw new StudentSessionNotFoundError();
    // Time ran out (or the expiry finalization already ran): the Test is graded
    // from its drafts and the student sees the result instead of a conflict.
    const expired =
      (record.status === 'ACTIVE' && record.expiresAt.getTime() <= now.getTime()) ||
      record.finalizeToken === expiryToken(publicId);
    // A finalization already under way is resumed by getTest with its own token,
    // whatever token this request carries (the original may be lost with its tab).
    if (!expired && record.status !== 'FINALIZING') {
      try {
        await this.finalize(actor, publicId, token, now);
      } catch (error) {
        // Lost a race with another submit: resume its grading (getTest below) unless
        // it already finished, which stays a conflict.
        if (!(error instanceof StudentAlreadyAnsweredError)) throw error;
        const latest = await this.deps.tests.findTest(publicId, actor.publicId);
        if (latest?.status !== 'FINALIZING') throw error;
      }
    }
    return this.getTest(actor, publicId, now);
  }

  /** Steps 1–3; safe to repeat with the same token (recovery). */
  private async finalize(
    actor: TestActor,
    publicId: string,
    token: string,
    now: Date,
  ): Promise<void> {
    const start = await this.deps.tests.beginFinalize(publicId, actor.publicId, token);
    if (start.kind === 'NOT_FOUND') throw new StudentSessionNotFoundError();
    if (start.kind === 'OTHER_TOKEN')
      throw new StudentAlreadyAnsweredError('This Test was already submitted');
    if (start.record.status === 'FINALIZED') return;
    if (start.record.status !== 'FINALIZING') throw new StudentSessionNotFoundError();

    const rows = await this.deps.tests.listQuestions(publicId, actor.publicId);
    for (const row of rows) await this.gradeOne(actor, publicId, token, row, now);
    await this.deps.tests.markFinalized(publicId, now);
  }

  private async gradeOne(
    actor: TestActor,
    publicId: string,
    finalizeToken: string,
    row: TestQuestionRecord,
    now: Date,
  ): Promise<void> {
    let submission = row.submission;
    if (!submission) {
      const draft = row.draftAnswer;
      const instance = reconstruct(row.question);
      const policy = parseAnswerPolicy(row.answerPolicy);
      let verdict: { correct: boolean; feedback: string; expected: string; received: string };
      if (draft === null || draft.trim() === '') {
        verdict = {
          correct: false,
          feedback: 'UNANSWERED',
          expected: evaluateWithPolicy(instance, policy, instance.answer).expected,
          received: '',
        };
      } else {
        try {
          verdict = evaluateWithPolicy(instance, policy, draft);
        } catch (error) {
          if (!(error instanceof ContentValidationError)) throw error;
          verdict = {
            correct: false,
            feedback: 'INCORRECT',
            expected: evaluateWithPolicy(instance, policy, instance.answer).expected,
            received: draft,
          };
        }
      }
      submission = await this.deps.answers.insertSubmission({
        sessionPublicId: row.question.publicId,
        submissionToken: finalizeSubmissionToken(finalizeToken, row.question.publicId),
        submittedAnswer: draft ?? '',
        correct: verdict.correct,
        feedback: verdict.feedback,
        expected: verdict.expected,
        received: verdict.received,
        learningEventPublicId: null,
      });
    }
    // Unanswered questions never produce evidence (no false lapse in mastery).
    if (submission.feedback === 'UNANSWERED') return;
    await this.deps.pipeline.complete(actor.publicId, row.question, submission, now, {
      context: 'ASSESSMENT',
      activity: 'TEST',
      studySessionRef: publicId,
    });
  }

  private result(rows: readonly TestQuestionRecord[]): NonNullable<TestView['result']> {
    const scored = rows.map((r) => {
      const policy = parseAnswerPolicy(r.answerPolicy);
      return {
        correct: r.submission?.correct ?? false,
        weight: policy?.weight ?? 1,
        answered: Boolean(r.submission && r.submission.feedback !== 'UNANSWERED'),
      };
    });
    return {
      score: scoreTest(scored),
      questions: rows.map((r) => ({
        questionPublicId: r.question.publicId,
        position: r.position,
        prompt: r.question.prompt,
        format: r.question.format,
        submitted: r.submission?.submittedAnswer ?? '',
        expected: r.submission?.expected ?? r.question.answerKey,
        correct: r.submission?.correct ?? false,
        feedback: r.submission?.feedback ?? 'UNANSWERED',
      })),
    };
  }
}
