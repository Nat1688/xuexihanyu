/**
 * M4 — StudySessionService: thin orchestration of multi-question Learn sessions.
 *
 * Reuses, never duplicates:
 *   - content access + published items via the CP-05 `StudentContentReader`;
 *   - question generation via CP-02 `ExerciseService` (deterministic seed);
 *   - question snapshots + idempotent submissions via the CP-05 repository;
 *   - evaluation via the pure CP-02 `evaluateAnswer`;
 *   - evidence + mastery via the shared `SubmissionPipeline` (context LEARN).
 *
 * Owns only `study_sessions` orchestration state (pure `learn-policy`).
 */
import { randomUUID } from 'node:crypto';
import { ContentValidationError } from '../../content/domain/content-errors';
import { type ExerciseService } from '../../exercise/application/exercise-service';
import {
  evaluateAnswer,
  questionFieldOf,
  type ExerciseFormat,
  type ExerciseInstance,
  type ExerciseMode,
} from '../../exercise/domain';
import { type Role } from '../../identity/domain/role';
import {
  type AnswerSessionRecord,
  type AnswerSessionRepository,
  type AnswerSubmissionRecord,
  type StudentContentReader,
} from '../../student/application/student-ports';
import { type SubmissionPipeline } from '../../student/application/submission-pipeline';
import {
  StudentAlreadyAnsweredError,
  StudentInvalidAnswerError,
  StudentInvalidTokenError,
  StudentNoContentError,
  StudentSessionExpiredError,
  StudentSessionNotFoundError,
  isStudent,
  isValidSubmissionToken,
} from '../../student/domain';
import {
  LEARN_LIMITS,
  applyAnswer,
  initialLearnState,
  learnProgress,
  markEnded,
  markIssued,
  markRemoved,
  parseLearnState,
  planNext,
  type LearnEndReason,
  type LearnState,
} from '../domain/learn-policy';
import {
  StudyVersionConflict,
  type PrismaStudySessionRepository,
  type StudySessionRecord,
  type StudyStatus,
} from '../infrastructure/prisma-study-session.repository';

export interface StudyActor {
  readonly publicId: string;
  readonly roles: readonly Role[];
}

export interface StudySessionView {
  readonly sessionPublicId: string;
  readonly lessonPublicId: string;
  readonly kind: 'LEARN' | 'TEST';
  readonly status: StudyStatus;
  readonly endReason: LearnEndReason | null;
  readonly expiresAt: Date;
  readonly progress: ReturnType<typeof learnProgress>;
  /** M6: the assignment this session fulfils, if any. */
  readonly assignmentPublicId: string | null;
}

export interface StudyQuestionView {
  readonly sessionPublicId: string;
  readonly questionPublicId: string;
  readonly position: number;
  readonly mode: ExerciseMode;
  readonly format: ExerciseFormat;
  readonly prompt: string;
  readonly options: readonly string[] | null;
  readonly expiresAt: Date;
}

export type NextView =
  | {
      readonly done: false;
      readonly question: StudyQuestionView;
      readonly session: StudySessionView;
    }
  | { readonly done: true; readonly session: StudySessionView };

export interface StudyAnswerView {
  readonly correct: boolean;
  readonly feedback: 'CORRECT' | 'INCORRECT';
  readonly expected: string;
  readonly received: string;
  readonly integrityStatus: 'COMPLETE';
  readonly session: StudySessionView;
}

export interface StudySessionServiceDeps {
  readonly studies: PrismaStudySessionRepository;
  readonly content: StudentContentReader;
  readonly exercises: ExerciseService;
  readonly answers: AnswerSessionRepository;
  readonly pipeline: SubmissionPipeline;
  readonly newPublicId?: () => string;
}

const MAX_RETRIES = 5;

function statusFor(reason: LearnEndReason | null): StudyStatus {
  if (!reason) return 'ACTIVE';
  return reason === 'COMPLETED' ? 'COMPLETED' : 'ABANDONED';
}

export class StudySessionService {
  constructor(private readonly deps: StudySessionServiceDeps) {}

  private id(): string {
    return (this.deps.newPublicId ?? randomUUID)();
  }

  private assertStudent(actor: StudyActor): void {
    if (!isStudent(actor.roles)) throw new StudentNoContentError();
  }

  private view(record: StudySessionRecord, state: LearnState): StudySessionView {
    return {
      sessionPublicId: record.publicId,
      lessonPublicId: record.lessonPublicId,
      kind: record.kind,
      status: record.status,
      endReason: state.endReason,
      expiresAt: record.expiresAt,
      progress: learnProgress(state),
      assignmentPublicId: record.assignmentPublicId,
    };
  }

  private async load(actor: StudyActor, publicId: string): Promise<StudySessionRecord> {
    const record = await this.deps.studies.findForActor(publicId, actor.publicId);
    if (!record || record.kind !== 'LEARN') throw new StudentSessionNotFoundError();
    return record;
  }

  /** Lazily end an expired ACTIVE session (state + status) and return the fresh record. */
  private async expireIfNeeded(record: StudySessionRecord, now: Date): Promise<StudySessionRecord> {
    if (record.status !== 'ACTIVE' || record.expiresAt.getTime() > now.getTime()) return record;
    const state = markEnded(parseLearnState(record.state), 'EXPIRED');
    try {
      await this.deps.studies.saveState(
        record.publicId,
        record.version,
        state as never,
        'ABANDONED',
      );
    } catch (error) {
      if (!(error instanceof StudyVersionConflict)) throw error;
    }
    return (await this.deps.studies.findForActor(record.publicId, record.actorPublicId)) ?? record;
  }

  /** Start (or resume) the learner's ACTIVE Learn session for a lesson. */
  async startLearn(
    actor: StudyActor,
    lessonPublicId: string,
    now: Date,
    assignmentPublicId: string | null = null,
  ): Promise<StudySessionView> {
    this.assertStudent(actor);
    let focus: Set<string> | null = null;
    if (assignmentPublicId !== null) {
      // M6: only the student's own LEARN assignment for this lesson; anything
      // else (foreign, other activity, other lesson, unenrolled) is a uniform 404.
      const assignment = await this.deps.studies.findAssignmentForStudent(
        assignmentPublicId,
        actor.publicId,
      );
      if (
        !assignment ||
        assignment.activityKind !== 'LEARN' ||
        assignment.lessonPublicId !== lessonPublicId
      ) {
        throw new StudentSessionNotFoundError();
      }
      // M8: targeted review — the teacher's focus items only.
      const ids = (assignment.activityConfig as { focusItemIds?: unknown } | null)?.focusItemIds;
      if (Array.isArray(ids))
        focus = new Set(ids.filter((id): id is string => typeof id === 'string'));
    }
    const items = await this.deps.content.listPublishedLessonItems(lessonPublicId, actor.publicId);
    if (!items) throw new StudentSessionNotFoundError();
    const existing = await this.deps.studies.findActive(
      actor.publicId,
      lessonPublicId,
      'LEARN',
      now,
      assignmentPublicId,
    );
    if (existing) return this.view(existing, parseLearnState(existing.state));

    const eligible = items
      .filter((item) => item.simplified?.trim() && item.meaning?.trim())
      .filter((item) => !focus || focus.has(item.learningItemPublicId))
      .map((item) => item.learningItemPublicId);
    if (!eligible.length) throw new StudentNoContentError();
    const state = initialLearnState(eligible);
    const publicId = this.id();
    // M6: concurrent starts converge on one ACTIVE session (advisory lock).
    const record = await this.deps.studies.resumeOrCreate(
      {
        publicId,
        actorPublicId: actor.publicId,
        lessonPublicId,
        kind: 'LEARN',
        config: { version: 1, limits: LEARN_LIMITS } as never,
        itemSnapshot: state.queue,
        seed: publicId,
        state: state as never,
        expiresAt: new Date(now.getTime() + LEARN_LIMITS.sessionTtlMs),
        assignmentPublicId,
      },
      now,
    );
    return this.view(record, parseLearnState(record.state));
  }

  async getSession(actor: StudyActor, publicId: string, now: Date): Promise<StudySessionView> {
    this.assertStudent(actor);
    const record = await this.expireIfNeeded(await this.load(actor, publicId), now);
    return this.view(record, parseLearnState(record.state));
  }

  /**
   * Return the current unanswered question or issue the next one. Concurrent
   * calls converge on ONE question (optimistic version + unique position).
   */
  async next(actor: StudyActor, publicId: string, now: Date): Promise<NextView> {
    this.assertStudent(actor);
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      const record = await this.expireIfNeeded(await this.load(actor, publicId), now);
      let state = parseLearnState(record.state);
      if (record.status !== 'ACTIVE') return { done: true, session: this.view(record, state) };
      const plan = planNext(state);
      try {
        if (plan.kind === 'CURRENT') {
          const found = await this.deps.studies.findQuestion(
            publicId,
            plan.current.questionPublicId,
            actor.publicId,
          );
          if (!found) throw new StudentSessionNotFoundError();
          return {
            done: false,
            question: this.questionView(publicId, found.question, found.position),
            session: this.view(record, state),
          };
        }
        if (plan.kind === 'END') {
          state = markEnded(state, plan.reason);
          await this.deps.studies.saveState(
            publicId,
            record.version,
            state as never,
            statusFor(plan.reason),
            plan.reason === 'COMPLETED' ? now : null,
          );
          continue;
        }
        const lessonItems = await this.deps.content.listPublishedLessonItems(
          record.lessonPublicId,
          actor.publicId,
        );
        if (!lessonItems) {
          await this.deps.studies.saveState(
            publicId,
            record.version,
            markEnded(state, 'UNAVAILABLE') as never,
            'ABANDONED',
          );
          continue;
        }
        const batch = lessonItems.some((item) => item.learningItemPublicId === plan.itemId)
          ? await this.deps.exercises.generate({
              lessonPublicId: record.lessonPublicId,
              mode: plan.mode,
              format: plan.format,
              limit: lessonItems.length,
              distractors: 3,
              seed: `${record.seed}:${plan.position}`,
            })
          : null;
        const instance = batch?.instances.find((row) => row.learningItemPublicId === plan.itemId);
        if (!instance) {
          // Item no longer in the lesson / not generatable: drop it, keep the session going.
          await this.deps.studies.saveState(
            publicId,
            record.version,
            markRemoved(state, plan.itemId) as never,
          );
          continue;
        }
        const questionPublicId = this.id();
        const question = await this.deps.studies.issueQuestion({
          studyPublicId: publicId,
          expectedVersion: record.version,
          state: markIssued(state, plan, questionPublicId) as never,
          questionPublicId,
          position: plan.position,
          question: {
            actorPublicId: actor.publicId,
            lessonPublicId: record.lessonPublicId,
            learningItemPublicId: instance.learningItemPublicId,
            mode: instance.mode,
            format: instance.format,
            prompt: instance.prompt,
            options: instance.options,
            answerKey: instance.answer,
            expiresAt: record.expiresAt,
          },
        });
        const fresh = await this.load(actor, publicId);
        return {
          done: false,
          question: this.questionView(publicId, question, plan.position),
          session: this.view(fresh, parseLearnState(fresh.state)),
        };
      } catch (error) {
        if (!(error instanceof StudyVersionConflict)) throw error;
      }
    }
    throw new StudentNoContentError();
  }

  /**
   * Grade one Learn question. Idempotent on the submission token: a replay
   * completes any missing evidence/mastery/state work and returns the stored
   * verdict; a different token for an answered question is refused.
   */
  async answer(
    actor: StudyActor,
    publicId: string,
    questionPublicId: string,
    submissionToken: unknown,
    answer: unknown,
    now: Date,
  ): Promise<StudyAnswerView> {
    this.assertStudent(actor);
    if (!isValidSubmissionToken(submissionToken)) throw new StudentInvalidTokenError();
    const record = await this.load(actor, publicId);
    const found = await this.deps.studies.findQuestion(publicId, questionPublicId, actor.publicId);
    if (!found) throw new StudentSessionNotFoundError();

    let submission: AnswerSubmissionRecord;
    if (found.submission) {
      if (found.submission.submissionToken !== submissionToken)
        throw new StudentAlreadyAnsweredError();
      submission = found.submission;
    } else {
      if (record.status !== 'ACTIVE') throw new StudentSessionExpiredError();
      if (found.question.expiresAt.getTime() <= now.getTime())
        throw new StudentSessionExpiredError();
      let verdict: ReturnType<typeof evaluateAnswer>;
      try {
        verdict = evaluateAnswer(reconstruct(found.question), answer);
      } catch (error) {
        if (error instanceof ContentValidationError) throw new StudentInvalidAnswerError();
        throw error;
      }
      submission = await this.deps.answers.insertSubmission({
        sessionPublicId: questionPublicId,
        submissionToken,
        submittedAnswer: String(answer),
        correct: verdict.correct,
        feedback: verdict.feedback,
        expected: verdict.expected,
        received: verdict.received,
        learningEventPublicId: null,
      });
    }

    const completed = await this.deps.pipeline.complete(
      actor.publicId,
      found.question,
      submission,
      now,
      {
        context: 'PRACTICE',
        activity: 'LEARN',
        studySessionRef: publicId,
      },
    );
    const session = await this.applyToState(
      actor,
      publicId,
      found.position,
      completed.correct,
      now,
    );
    return {
      correct: completed.correct,
      feedback: completed.feedback === 'CORRECT' ? 'CORRECT' : 'INCORRECT',
      expected: completed.expected,
      received: completed.received,
      integrityStatus: 'COMPLETE',
      session,
    };
  }

  /** Apply a graded position to the state exactly once (optimistic retry). */
  private async applyToState(
    actor: StudyActor,
    publicId: string,
    position: number,
    correct: boolean,
    now: Date,
  ): Promise<StudySessionView> {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      const record = await this.load(actor, publicId);
      const state = parseLearnState(record.state);
      const applicable = !state.applied.includes(position) && state.current?.position === position;
      if (!applicable) return this.view(record, state);
      const { state: next } = applyAnswer(state, position, correct);
      try {
        await this.deps.studies.saveState(
          publicId,
          record.version,
          next as never,
          statusFor(next.endReason),
          next.endReason === 'COMPLETED' ? now : null,
        );
        const fresh = await this.load(actor, publicId);
        return this.view(fresh, parseLearnState(fresh.state));
      } catch (error) {
        if (!(error instanceof StudyVersionConflict)) throw error;
      }
    }
    const record = await this.load(actor, publicId);
    return this.view(record, parseLearnState(record.state));
  }

  private questionView(
    sessionPublicId: string,
    question: AnswerSessionRecord,
    position: number,
  ): StudyQuestionView {
    return {
      sessionPublicId,
      questionPublicId: question.publicId,
      position,
      mode: question.mode,
      format: question.format,
      prompt: question.prompt,
      options: question.options === null ? null : [...question.options],
      expiresAt: question.expiresAt,
    };
  }
}

/** Rebuild the CP-02 instance from the immutable question snapshot (answer key stays server-side). */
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
