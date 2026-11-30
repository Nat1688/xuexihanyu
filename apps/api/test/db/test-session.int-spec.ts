/**
 * M7 — configurable Test against REAL PostgreSQL 17 (`clp_test`).
 *
 * Research 05 Part A (A-1…A-8) and Part B, 08 Part B/C:
 *   - no key, expected answer or verdict before FINALIZED;
 *   - legacy and Learn endpoints refuse Test questions (uniform 404, nothing written);
 *   - drafts only while ACTIVE; whole-test submit with ONE effective token;
 *   - unanswered = incorrect with no evidence; answered = ASSESSMENT/TEST evidence;
 *   - recovery with the same token; regrading from the snapshot reproduces the result;
 *   - expiry finalizes with drafts; TEST assignment uses the teacher's configuration.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';
import { CourseAccessService } from '../../src/modules/admissions/course-access.service';
import {
  evaluateWithPolicy,
  parseAnswerPolicy,
  questionFieldOf,
  type ExerciseInstance,
} from '../../src/modules/exercise/domain';
import { ExerciseService } from '../../src/modules/exercise/application/exercise-service';
import { PrismaExerciseContentReader } from '../../src/modules/exercise/infrastructure/prisma-exercise-content.reader';
import { PrismaService } from '../../src/modules/foundation/prisma.service';
import { LearningEventService } from '../../src/modules/learning-events/application/learning-event-service';
import { PrismaLearningEventRepository } from '../../src/modules/learning-events/infrastructure/prisma-learning-event.repository';
import { MasteryService } from '../../src/modules/mastery/application/mastery-service';
import { PrismaMasteryDerivationLock } from '../../src/modules/mastery/infrastructure/prisma-mastery-derivation.lock';
import { PrismaMasteryEventReader } from '../../src/modules/mastery/infrastructure/prisma-mastery-event.reader';
import { PrismaMasteryProjectionRepository } from '../../src/modules/mastery/infrastructure/prisma-mastery-projection.repository';
import { SubmissionPipeline } from '../../src/modules/student/application/submission-pipeline';
import { StudentService } from '../../src/modules/student/application/student-service';
import {
  StudentAlreadyAnsweredError,
  StudentInvalidAnswerError,
  StudentSessionExpiredError,
  StudentSessionNotFoundError,
} from '../../src/modules/student/domain';
import { PrismaAnswerSessionRepository } from '../../src/modules/student/infrastructure/prisma-answer-session.repository';
import { PrismaStudentContentReader } from '../../src/modules/student/infrastructure/prisma-student-content.reader';
import { PrismaStudentProgressReader } from '../../src/modules/student/infrastructure/prisma-student-progress.reader';
import { StudySessionService } from '../../src/modules/study/application/study-session.service';
import { TestSessionService } from '../../src/modules/study/application/test-session.service';
import { expiryToken } from '../../src/modules/study/domain/test-policy';
import { PrismaStudySessionRepository } from '../../src/modules/study/infrastructure/prisma-study-session.repository';
import { PrismaTestSessionRepository } from '../../src/modules/study/infrastructure/prisma-test-session.repository';
import { readAssignmentCompletions } from '../../src/modules/study/infrastructure/assignment-completion.reader';
import { TeacherService } from '../../src/modules/teacher/application/teacher-service';
import {
  PrismaTeacherAssignmentRepository,
  PrismaTeacherClassRepository,
  PrismaTeacherEnrollmentRepository,
  PrismaTeacherEvidenceReader,
  PrismaTeacherNoteRepository,
} from '../../src/modules/teacher/infrastructure';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;
const NOW = new Date('2026-11-28T09:00:00.000Z');
const VOCAB: Array<[string, string | null, string]> = [
  ['你好', null, 'xin chào'],
  ['谢谢', '謝謝', 'cảm ơn'],
  ['学生', '學生', 'học sinh'],
  ['老师', '老師', 'giáo viên'],
];
type Actor = { publicId: string; roles: readonly ['STUDENT'] };

describeDb('M7 configurable Test (PostgreSQL 17)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const db = prisma as unknown as PrismaService;
  const answers = new PrismaAnswerSessionRepository(db);
  const events = new LearningEventService({ repository: new PrismaLearningEventRepository(db) });
  const mastery = new MasteryService({
    events: new PrismaMasteryEventReader(db),
    projections: new PrismaMasteryProjectionRepository(db),
    lock: new PrismaMasteryDerivationLock(db),
    ruleVersion: 2,
  });
  const content = new PrismaStudentContentReader(db, new CourseAccessService(db));
  const exercises = new ExerciseService({ content: new PrismaExerciseContentReader(db) });
  const studies = new PrismaStudySessionRepository(db);
  const testRepo = new PrismaTestSessionRepository(db);
  const pipeline = new SubmissionPipeline({
    sessions: answers,
    events,
    mastery,
    evidenceSchemaVersion: 2,
  });
  const tests = new TestSessionService({
    tests: testRepo,
    studies,
    content,
    exercises,
    answers,
    pipeline,
  });
  const learn = new StudySessionService({ studies, content, exercises, answers, pipeline });
  const legacy = new StudentService({
    content,
    progress: new PrismaStudentProgressReader(db),
    sessions: answers,
    exercises,
    events,
    mastery,
  });
  const teacherService = new TeacherService({
    classes: new PrismaTeacherClassRepository(db),
    enrollments: new PrismaTeacherEnrollmentRepository(db),
    assignments: new PrismaTeacherAssignmentRepository(db),
    evidence: new PrismaTeacherEvidenceReader(db),
    notes: new PrismaTeacherNoteRepository(db),
  });

  const userIds: string[] = [];
  const courseIds: string[] = [];
  const itemIds: string[] = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const token = () => `tok-${randomUUID()}`;

  async function fixture() {
    const s = tag();
    const teacherRow = await prisma.user.create({
      data: { login: `m7t-${s}`, loginNormalized: `m7t-${s}`, state: 'ACTIVE' },
    });
    userIds.push(teacherRow.id);
    const course = await prisma.course.create({
      data: { slug: `m7-${s}`, title: 'M7', authorId: teacherRow.id, visibility: 'PUBLISHED' },
    });
    courseIds.push(course.id);
    const klass = await prisma.teachingClass.create({
      data: { ownerId: teacherRow.id, title: 'Lớp M7' },
    });
    const students: Array<{ row: { id: string; publicId: string }; actor: Actor }> = [];
    for (let i = 0; i < 2; i++) {
      const st = await prisma.user.create({
        data: {
          login: `m7s${i}-${s}`,
          loginNormalized: `m7s${i}-${s}`,
          state: 'ACTIVE',
          roles: { create: { role: 'STUDENT' } },
        },
      });
      userIds.push(st.id);
      await prisma.classEnrollment.create({ data: { classId: klass.id, studentId: st.id } });
      await prisma.courseApplication.create({
        data: {
          studentId: st.id,
          courseId: course.id,
          status: 'APPROVED',
          decidedAt: NOW,
          reviewerId: teacherRow.id,
          classId: klass.id,
        },
      });
      students.push({ row: st, actor: { publicId: st.publicId, roles: ['STUDENT'] } });
    }
    const unit = await prisma.unit.create({
      data: { slug: 'u', title: 'U', courseId: course.id, visibility: 'PUBLISHED' },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: 'l', title: 'Bài M7', unitId: unit.id, visibility: 'PUBLISHED' },
    });
    for (const [position, [simplified, traditional, meaning]] of VOCAB.entries()) {
      const item = await prisma.learningItem.create({
        data: {
          kind: 'VOCABULARY',
          simplified,
          traditional,
          pinyin: 'pin',
          meaning,
          authorId: teacherRow.id,
          reference: position === 0 ? { acceptedAnswers: { simplified: ['妳好'] } } : undefined,
        },
      });
      itemIds.push(item.id);
      await prisma.lessonLearningItem.create({
        data: { lessonId: lesson.id, learningItemId: item.id, position },
      });
    }
    return {
      teacher: { publicId: teacherRow.publicId, roles: ['TEACHER'] as const },
      klass,
      lesson,
      students,
    };
  }

  async function keyOf(questionPublicId: string): Promise<string> {
    return (await prisma.answerSession.findUniqueOrThrow({ where: { publicId: questionPublicId } }))
      .answerKey;
  }

  afterAll(async () => {
    await prisma.masteryProjection.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.answerSubmission.deleteMany({
      where: { exerciseSession: { actorId: { in: userIds } } },
    });
    await prisma.answerSession.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.studySession.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.learningEvent.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.courseApplication.deleteMany({ where: { studentId: { in: userIds } } });
    await prisma.lessonAssignment.deleteMany({ where: { studentId: { in: userIds } } });
    await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.teachingClass.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.learningItem.deleteMany({ where: { id: { in: itemIds } } });
    await prisma.userRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it('issues every question up front with no key; concurrent starts converge on one Test', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const started = await Promise.all(
      Array.from({ length: 5 }, () => tests.startTest(a.actor, lesson.publicId, NOW)),
    );
    expect(new Set(started.map((t) => t.sessionPublicId)).size).toBe(1);
    const view = started[0];
    expect(view.status).toBe('ACTIVE');
    expect(view.result).toBeNull();
    expect(view.questions).toHaveLength(4);
    expect(view.questions.map((q) => q.format)).toEqual([
      'MULTIPLE_CHOICE',
      'TYPING',
      'MULTIPLE_CHOICE',
      'TYPING',
    ]);
    const json = JSON.stringify(view);
    for (const forbidden of ['answerKey', 'expected', 'correct', 'answerPolicy'])
      expect(json).not.toContain(forbidden);
    const rows = await prisma.answerSession.findMany({
      where: { studySession: { publicId: view.sessionPublicId } },
    });
    expect(rows.every((r) => r.answerPolicy !== null)).toBe(true);
  });

  it('A-1/A-2/A-3: legacy, Learn and cross-actor access to Test questions is a uniform 404 with nothing written', async () => {
    const { lesson, students } = await fixture();
    const [a, b] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    const qid = view.questions[0].questionPublicId;
    const key = await keyOf(qid);
    await expect(legacy.getExercise(a.actor as never, qid, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(
      legacy.submitAnswer(a.actor as never, qid, token(), key, NOW),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(legacy.getResult(a.actor as never, qid, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(learn.next(a.actor, view.sessionPublicId, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(
      learn.answer(a.actor, view.sessionPublicId, qid, token(), key, NOW),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(tests.getTest(b.actor, view.sessionPublicId, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(
      tests.saveDraft(b.actor, view.sessionPublicId, qid, key, NOW),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(tests.submit(b.actor, view.sessionPublicId, token(), NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    expect(
      await prisma.answerSubmission.count({ where: { exerciseSession: { actorId: a.row.id } } }),
    ).toBe(0);
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(0);
  });

  it('A-4…A-7 + B: drafts, whole-test submit, one effective token, derived score, no evidence for blanks', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    const [q0, q1, q2] = view.questions;
    await expect(
      tests.saveDraft(a.actor, view.sessionPublicId, q0.questionPublicId, 'không có', NOW),
    ).rejects.toBeInstanceOf(StudentInvalidAnswerError);
    await tests.saveDraft(
      a.actor,
      view.sessionPublicId,
      q0.questionPublicId,
      await keyOf(q0.questionPublicId),
      NOW,
    );
    await tests.saveDraft(a.actor, view.sessionPublicId, q1.questionPublicId, 'sai', NOW);
    await tests.saveDraft(
      a.actor,
      view.sessionPublicId,
      q2.questionPublicId,
      await keyOf(q2.questionPublicId),
      NOW,
    );
    // q3 stays blank.
    const resumed = await tests.getTest(a.actor, view.sessionPublicId, NOW);
    expect(resumed.questions[1].draft).toBe('sai');
    expect(
      await prisma.answerSubmission.count({ where: { exerciseSession: { actorId: a.row.id } } }),
    ).toBe(0);

    const t1 = token();
    const t2 = token();
    const outcomes = await Promise.allSettled([
      tests.submit(a.actor, view.sessionPublicId, t1, NOW),
      tests.submit(a.actor, view.sessionPublicId, t2, NOW),
    ]);
    const won = outcomes.filter((o) => o.status === 'fulfilled');
    const lost = outcomes.filter((o) => o.status === 'rejected') as PromiseRejectedResult[];
    // One token wins. The other request either resumes that grading (release audit
    // HIGH-1) or, if it arrives after grading finished, gets the conflict; exactly-once
    // grading is asserted on the evidence below either way.
    expect(won.length).toBeGreaterThanOrEqual(1);
    for (const l of lost) expect(l.reason).toBeInstanceOf(StudentAlreadyAnsweredError);
    const winner = (
      await prisma.studySession.findFirstOrThrow({ where: { publicId: view.sessionPublicId } })
    ).finalizeToken!;

    const final = await tests.submit(a.actor, view.sessionPublicId, winner, NOW); // replay
    expect(final.status).toBe('FINALIZED');
    expect(final.result?.score).toEqual({
      totalQuestions: 4,
      answered: 3,
      correct: 2,
      points: 2,
      maxPoints: 4,
      percent: 50,
    });
    expect(final.result?.questions[3]).toMatchObject({
      feedback: 'UNANSWERED',
      correct: false,
      submitted: '',
    });
    await expect(tests.submit(a.actor, view.sessionPublicId, token(), NOW)).rejects.toBeInstanceOf(
      StudentAlreadyAnsweredError,
    );
    await expect(
      tests.saveDraft(a.actor, view.sessionPublicId, q1.questionPublicId, 'đổi', NOW),
    ).rejects.toBeInstanceOf(StudentSessionExpiredError);

    const evidence = await prisma.learningEvent.findMany({ where: { actorId: a.row.id } });
    expect(evidence).toHaveLength(3); // the blank question produced none
    for (const e of evidence)
      expect(e.metadata).toMatchObject({
        context: 'ASSESSMENT',
        activity: 'TEST',
        studySessionRef: view.sessionPublicId,
      });
    expect(
      await prisma.answerSubmission.count({ where: { exerciseSession: { actorId: a.row.id } } }),
    ).toBe(4);

    // Regrading from the frozen snapshot reproduces every stored verdict.
    const rows = await prisma.answerSession.findMany({
      where: { studySession: { publicId: view.sessionPublicId } },
      include: { submissions: true },
    });
    for (const row of rows) {
      const sub = row.submissions[0];
      if (sub.feedback === 'UNANSWERED') continue;
      const instance: ExerciseInstance = {
        definition: {
          learningItemPublicId: 'x',
          mode: row.mode as never,
          format: row.format as never,
        },
        learningItemPublicId: 'x',
        mode: row.mode as never,
        format: row.format as never,
        questionField: questionFieldOf(row.mode as never),
        prompt: row.prompt,
        options: row.options as string[] | null,
        answer: row.answerKey,
      };
      expect(
        evaluateWithPolicy(instance, parseAnswerPolicy(row.answerPolicy), sub.submittedAnswer)
          .correct,
      ).toBe(sub.correct);
    }
  });

  it('A-8: an interrupted finalization resumes with the same token and completes exactly once', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    await tests.saveDraft(
      a.actor,
      view.sessionPublicId,
      view.questions[0].questionPublicId,
      await keyOf(view.questions[0].questionPublicId),
      NOW,
    );
    const t = token();
    // Step 1 only (simulated crash before grading).
    expect((await testRepo.beginFinalize(view.sessionPublicId, a.row.publicId, t)).kind).toBe(
      'STARTED',
    );
    // While FINALIZING, drafts are closed.
    await expect(
      tests.saveDraft(a.actor, view.sessionPublicId, view.questions[1].questionPublicId, 'x', NOW),
    ).rejects.toBeInstanceOf(StudentSessionExpiredError);
    const done = await tests.submit(a.actor, view.sessionPublicId, t, NOW);
    expect(done.status).toBe('FINALIZED');
    expect(done.result?.score.correct).toBe(1);
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
  });

  it('release audit HIGH-1: a stuck submit completes from another tab or device, exactly once', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    const q = view.questions[0].questionPublicId;
    await tests.saveDraft(a.actor, view.sessionPublicId, q, await keyOf(q), NOW);
    const original = token();
    // The submit started grading, then its request failed; the tab (and its token) is gone.
    expect(
      (await testRepo.beginFinalize(view.sessionPublicId, a.row.publicId, original)).kind,
    ).toBe('STARTED');
    // Another device submits with its own token: the grading resumes instead of a 409.
    const done = await tests.submit(a.actor, view.sessionPublicId, token(), NOW);
    expect(done.status).toBe('FINALIZED');
    expect(done.result?.score).toMatchObject({ totalQuestions: 4, answered: 1, correct: 1 });
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
    // The original token and plain reopening agree; nothing is counted twice.
    expect((await tests.submit(a.actor, view.sessionPublicId, original, NOW)).status).toBe(
      'FINALIZED',
    );
    expect((await tests.getTest(a.actor, view.sessionPublicId, NOW)).result?.score.correct).toBe(1);
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
  });

  it('release audit HIGH-1: reopening a stuck submit (no token at all) completes the grading', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    const q = view.questions[1].questionPublicId;
    await tests.saveDraft(a.actor, view.sessionPublicId, q, await keyOf(q), NOW);
    await testRepo.beginFinalize(view.sessionPublicId, a.row.publicId, token());
    const reopened = await tests.getTest(a.actor, view.sessionPublicId, NOW);
    expect(reopened.status).toBe('FINALIZED');
    expect(reopened.result?.score).toMatchObject({ answered: 1, correct: 1 });
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
  });

  it('re-review R1: starting practice again finishes a stuck practice Test first, exactly once', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    const q = view.questions[0].questionPublicId;
    await tests.saveDraft(a.actor, view.sessionPublicId, q, await keyOf(q), NOW);
    // The submit started grading and its request failed; the tab is gone.
    await testRepo.beginFinalize(view.sessionPublicId, a.row.publicId, token());
    // Another device (or a reload) starts practice on the same lesson.
    const next = await tests.startTest(a.actor, lesson.publicId, NOW);
    expect(next.sessionPublicId).not.toBe(view.sessionPublicId);
    expect(next.status).toBe('ACTIVE');
    const old = await prisma.studySession.findUniqueOrThrow({
      where: { publicId: view.sessionPublicId },
    });
    expect(old.status).toBe('FINALIZED');
    expect((await tests.getTest(a.actor, view.sessionPublicId, NOW)).result?.score).toMatchObject({
      answered: 1,
      correct: 1,
    });
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
    // Starting once more neither regrades nor adds evidence.
    await tests.startTest(a.actor, lesson.publicId, NOW);
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
  });

  it('re-review L4: a stuck practice Test that cannot be graded is reported and does not block practice', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const failures: Array<[string, string]> = [];
    const reporting = new TestSessionService({
      tests: testRepo,
      studies,
      content,
      exercises,
      answers,
      pipeline,
      onStuckTestFailure: (id, name) => failures.push([id, name]),
    });
    const view = await reporting.startTest(a.actor, lesson.publicId, NOW);
    await testRepo.beginFinalize(view.sessionPublicId, a.row.publicId, token());
    // Grading the stuck Test fails once (e.g. the database hiccups).
    const spy = jest
      .spyOn(testRepo, 'listQuestions')
      .mockRejectedValueOnce(new Error('simulated grading failure'));
    try {
      const next = await reporting.startTest(a.actor, lesson.publicId, NOW);
      expect(next.status).toBe('ACTIVE');
      expect(next.sessionPublicId).not.toBe(view.sessionPublicId);
    } finally {
      spy.mockRestore();
    }
    // Only the id and the error class are reported, never the message or answers.
    expect(failures).toEqual([[view.sessionPublicId, 'Error']]);
    const stuck = await prisma.studySession.findUniqueOrThrow({
      where: { publicId: view.sessionPublicId },
    });
    expect(stuck.status).toBe('FINALIZING');
    // The next start finishes it.
    await reporting.startTest(a.actor, lesson.publicId, NOW);
    expect(
      (await prisma.studySession.findUniqueOrThrow({ where: { publicId: view.sessionPublicId } }))
        .status,
    ).toBe('FINALIZED');
    expect(failures).toHaveLength(1);
  });

  it('re-review: a failing report never blocks the new practice attempt', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const throwing = new TestSessionService({
      tests: testRepo,
      studies,
      content,
      exercises,
      answers,
      pipeline,
      onStuckTestFailure: () => {
        throw new Error('log sink unavailable');
      },
    });
    const view = await throwing.startTest(a.actor, lesson.publicId, NOW);
    await testRepo.beginFinalize(view.sessionPublicId, a.row.publicId, token());
    const spy = jest
      .spyOn(testRepo, 'listQuestions')
      .mockRejectedValueOnce(new Error('simulated grading failure'));
    try {
      const next = await throwing.startTest(a.actor, lesson.publicId, NOW);
      expect(next.status).toBe('ACTIVE');
      expect(next.sessionPublicId).not.toBe(view.sessionPublicId);
    } finally {
      spy.mockRestore();
    }
  });

  it('re-review L4: practice start finishes only the same student stuck practice Tests of this lesson', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a, b] = students;
    // A second lesson with the same items, in the same course.
    const lesson2 = await prisma.lesson.create({
      data: {
        slug: `l2-${tag()}`,
        title: 'Bài M7 (2)',
        unitId: lesson.unitId,
        position: 1,
        visibility: 'PUBLISHED',
      },
    });
    for (const link of await prisma.lessonLearningItem.findMany({ where: { lessonId: lesson.id } }))
      await prisma.lessonLearningItem.create({
        data: {
          lessonId: lesson2.id,
          learningItemId: link.learningItemId,
          position: link.position,
        },
      });
    // Each stuck Test holds a correct answer, so grading it by mistake would write evidence.
    const stick = async (
      view: { sessionPublicId: string; questions: ReadonlyArray<{ questionPublicId: string }> },
      owner: { actor: Actor; row: { publicId: string } },
    ) => {
      const q = view.questions[0].questionPublicId;
      await tests.saveDraft(owner.actor, view.sessionPublicId, q, await keyOf(q), NOW);
      await testRepo.beginFinalize(view.sessionPublicId, owner.row.publicId, token());
      return view.sessionPublicId;
    };
    // Reports any stuck Test the start tried and failed to finish: none may be tried.
    const failures: string[] = [];
    const watched = new TestSessionService({
      tests: testRepo,
      studies,
      content,
      exercises,
      answers,
      pipeline,
      onStuckTestFailure: (id) => failures.push(id),
    });
    // Left FINALIZING: B's practice Test, A's practice Test in another lesson, A's assigned Test.
    const otherStudent = await stick(await tests.startTest(b.actor, lesson.publicId, NOW), b);
    const otherLesson = await stick(await tests.startTest(a.actor, lesson2.publicId, NOW), a);
    const asg = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'TEST' },
      NOW,
    );
    const assigned = await stick(await tests.startTest(a.actor, lesson.publicId, NOW, asg.id), a);
    await watched.startTest(a.actor, lesson.publicId, NOW);
    expect(failures).toEqual([]);
    for (const publicId of [otherStudent, otherLesson, assigned])
      expect((await prisma.studySession.findUniqueOrThrow({ where: { publicId } })).status).toBe(
        'FINALIZING',
      );
    expect(
      await prisma.learningEvent.count({ where: { actorId: { in: [a.row.id, b.row.id] } } }),
    ).toBe(0);
  });

  it('expiry finalizes with the drafts as they are', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW);
    const q = view.questions[0].questionPublicId;
    await tests.saveDraft(a.actor, view.sessionPublicId, q, await keyOf(q), NOW);
    const later = new Date(NOW.getTime() + 25 * 3_600_000);
    await expect(
      tests.saveDraft(a.actor, view.sessionPublicId, q, await keyOf(q), later),
    ).rejects.toBeInstanceOf(StudentSessionExpiredError);
    const expired = await tests.getTest(a.actor, view.sessionPublicId, later);
    expect(expired.status).toBe('FINALIZED');
    expect(expired.result?.score).toMatchObject({ totalQuestions: 4, answered: 1, correct: 1 });
  });

  it('review fix: submitting after time ran out returns the graded result, never a conflict', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a] = students;
    const asg = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'TEST' },
      NOW,
    );
    const view = await tests.startTest(a.actor, lesson.publicId, NOW, asg.id);
    const q = view.questions[0].questionPublicId;
    await tests.saveDraft(a.actor, view.sessionPublicId, q, await keyOf(q), NOW);
    const later = new Date(NOW.getTime() + 25 * 3_600_000);
    const row = {
      assignmentPublicId: asg.id,
      activityKind: 'TEST' as const,
      studentPublicId: a.row.publicId,
      lessonPublicId: lesson.publicId,
    };
    // Before anyone reopens it, the completion says the time ran out.
    expect((await readAssignmentCompletions(prisma, [row], later)).get(asg.id)).toEqual({
      total: 0,
      correct: 0,
      completed: false,
      expired: true,
    });
    expect((await readAssignmentCompletions(prisma, [row], NOW)).get(asg.id)?.expired).toBe(
      undefined,
    );
    // An interrupted expiry finalization (FINALIZING with the expiry token) is still
    // reported as "time ran out"; a student's own pending submit is not.
    await prisma.studySession.update({
      where: { publicId: view.sessionPublicId },
      data: { status: 'FINALIZING', finalizeToken: token() },
    });
    expect((await readAssignmentCompletions(prisma, [row], later)).get(asg.id)?.expired).toBe(
      undefined,
    );
    await prisma.studySession.update({
      where: { publicId: view.sessionPublicId },
      data: { finalizeToken: expiryToken(view.sessionPublicId) },
    });
    expect((await readAssignmentCompletions(prisma, [row], later)).get(asg.id)?.expired).toBe(true);

    // Submitting resumes the interrupted expiry finalization.
    const done = await tests.submit(a.actor, view.sessionPublicId, token(), later);
    expect(done.status).toBe('FINALIZED');
    expect(done.result?.score).toMatchObject({ totalQuestions: 4, answered: 1, correct: 1 });
    // A second submit (other tab, other token) after the expiry finalization also succeeds.
    const again = await tests.submit(a.actor, view.sessionPublicId, token(), later);
    expect(again.result?.score.correct).toBe(1);
    expect(await prisma.learningEvent.count({ where: { actorId: a.row.id } })).toBe(1);
    expect((await readAssignmentCompletions(prisma, [row], later)).get(asg.id)).toEqual({
      total: 4,
      correct: 1,
      completed: true,
    });
    // Before expiry, a different token is still refused (one effective submission).
    const fresh = await tests.startTest(students[1].actor, lesson.publicId, NOW);
    await tests.submit(students[1].actor, fresh.sessionPublicId, token(), NOW);
    await expect(
      tests.submit(students[1].actor, fresh.sessionPublicId, token(), NOW),
    ).rejects.toBeInstanceOf(StudentAlreadyAnsweredError);
  });

  it('review fix: a multiple-choice option stored in NFD can be chosen and is graded correct', async () => {
    const { lesson, students } = await fixture();
    const [a] = students;
    const view = await tests.startTest(a.actor, lesson.publicId, NOW, null, {
      formats: ['MULTIPLE_CHOICE'],
    });
    const q = view.questions[0].questionPublicId;
    const stored = await prisma.answerSession.findUniqueOrThrow({ where: { publicId: q } });
    const nfd = (stored.options as string[]).map((o) => o.normalize('NFD'));
    const keyNfd = stored.answerKey.normalize('NFD');
    expect(keyNfd).not.toBe(stored.answerKey.normalize('NFC')); // Vietnamese meaning
    await prisma.answerSession.update({
      where: { publicId: q },
      data: { options: nfd, answerKey: keyNfd },
    });
    // The browser sends NFC (e.g. typed or copied text); it still matches the NFD option.
    await tests.saveDraft(a.actor, view.sessionPublicId, q, keyNfd.normalize('NFC'), NOW);
    const resumed = await tests.getTest(a.actor, view.sessionPublicId, NOW);
    expect(resumed.questions[0].draft).toBe(keyNfd);
    const done = await tests.submit(a.actor, view.sessionPublicId, token(), NOW);
    expect(done.result?.questions[0]).toMatchObject({ correct: true });
  });

  it('review fix: accepted answers apply to their own field only', async () => {
    const { lesson, students } = await fixture();
    const [a, b] = students;
    const policies = async (sessionPublicId: string) =>
      (
        await prisma.answerSession.findMany({
          where: { studySession: { publicId: sessionPublicId } },
          include: { learningItem: true },
        })
      ).map((r) => ({ simplified: r.learningItem.simplified, policy: r.answerPolicy as never }));
    const zh = await tests.startTest(a.actor, lesson.publicId, NOW, null, {
      formats: ['TYPING'],
      typingMode: 'VI_TO_ZH',
    });
    const zhPolicies = await policies(zh.sessionPublicId);
    expect(zhPolicies.find((p) => p.simplified === '你好')?.policy).toMatchObject({
      field: 'simplified',
      accepted: ['妳好'],
    });
    const py = await tests.startTest(b.actor, lesson.publicId, NOW, null, {
      formats: ['TYPING'],
      typingMode: 'ZH_TO_PINYIN',
    });
    for (const p of await policies(py.sessionPublicId))
      expect(p.policy).toMatchObject({ field: 'pinyin', accepted: [] });
  });

  it('TEST assignment: teacher configuration wins; Learn never completes it; completion carries the score', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a] = students;
    const testA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      {
        studentId: a.row.publicId,
        lessonId: lesson.publicId,
        activity: 'TEST',
        testConfig: { questionCount: 3, formats: ['TYPING'], script: 'ACCEPT_TRADITIONAL' },
      },
      NOW,
    );
    expect(testA).toMatchObject({ activity: 'TEST', cycle: 1 });
    await expect(
      teacherService.createAssignment(
        teacher,
        klass.publicId,
        {
          studentId: a.row.publicId,
          lessonId: lesson.publicId,
          activity: 'TEST',
          testConfig: { questionCount: 99 },
        },
        NOW,
      ),
    ).rejects.toThrow();

    // A completed free Learn session does not complete the Test assignment.
    const l = await learn.startLearn(a.actor, lesson.publicId, NOW);
    for (let i = 0; i < 12; i++) {
      const next = await learn.next(a.actor, l.sessionPublicId, NOW);
      if (next.done) break;
      await learn.answer(
        a.actor,
        l.sessionPublicId,
        next.question.questionPublicId,
        token(),
        await keyOf(next.question.questionPublicId),
        NOW,
      );
    }
    let rows = await teacherService.listAssignments(teacher, klass.publicId, a.row.publicId);
    expect(rows.find((r) => r.id === testA.id)?.completion?.completed).toBe(false);

    // The student's requested config is ignored for an assigned Test.
    const view = await tests.startTest(a.actor, lesson.publicId, NOW, testA.id, {
      questionCount: 1,
    });
    expect(view.config).toMatchObject({
      questionCount: 3,
      formats: ['TYPING'],
      script: 'ACCEPT_TRADITIONAL',
    });
    expect(view.questions).toHaveLength(3);
    expect(view.questions.every((q) => q.format === 'TYPING')).toBe(true);
    // Traditional accepted because the teacher chose ACCEPT_TRADITIONAL and the item has it.
    for (const q of view.questions) {
      const row = await prisma.answerSession.findUniqueOrThrow({
        where: { publicId: q.questionPublicId },
        include: { learningItem: true },
      });
      await tests.saveDraft(
        a.actor,
        view.sessionPublicId,
        q.questionPublicId,
        row.learningItem.traditional ?? row.answerKey,
        NOW,
      );
    }
    const done = await tests.submit(a.actor, view.sessionPublicId, token(), NOW);
    expect(done.result?.score.correct).toBe(3);
    rows = await teacherService.listAssignments(teacher, klass.publicId, a.row.publicId);
    expect(rows.find((r) => r.id === testA.id)?.completion).toEqual({
      total: 3,
      correct: 3,
      completed: true,
    });
    // Another student cannot start this assignment.
    await expect(
      tests.startTest(students[1].actor, lesson.publicId, NOW, testA.id),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
  });

  it('review fix F1: reopening an assigned Test shows that Test (result or expiry grading), never a new one', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a] = students;
    const countTests = () =>
      prisma.studySession.count({ where: { actor: { id: a.row.id }, kind: 'TEST' } });

    // 1. Submitted, then "Xem kết quả kiểm tra": the same Test with its result.
    const submitted = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'TEST' },
      NOW,
    );
    const first = await tests.startTest(a.actor, lesson.publicId, NOW, submitted.id);
    const q = first.questions[0].questionPublicId;
    await tests.saveDraft(a.actor, first.sessionPublicId, q, await keyOf(q), NOW);
    await tests.submit(a.actor, first.sessionPublicId, token(), NOW);
    const reopened = await tests.startTest(a.actor, lesson.publicId, NOW, submitted.id);
    expect(reopened.sessionPublicId).toBe(first.sessionPublicId);
    expect(reopened.status).toBe('FINALIZED');
    expect(reopened.result?.score.correct).toBe(1);
    expect(await countTests()).toBe(1);

    // 2. A new cycle that ran out of time: reopening grades the old drafts.
    const repeat = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'TEST', repeat: true },
      NOW,
    );
    expect(repeat.cycle).toBe(2);
    const second = await tests.startTest(a.actor, lesson.publicId, NOW, repeat.id);
    expect(second.sessionPublicId).not.toBe(first.sessionPublicId);
    const q2 = second.questions[0].questionPublicId;
    await tests.saveDraft(a.actor, second.sessionPublicId, q2, await keyOf(q2), NOW);
    const later = new Date(NOW.getTime() + 25 * 3_600_000);
    const afterExpiry = await tests.startTest(a.actor, lesson.publicId, later, repeat.id);
    expect(afterExpiry.sessionPublicId).toBe(second.sessionPublicId);
    expect(afterExpiry.status).toBe('FINALIZED');
    expect(afterExpiry.result?.score).toMatchObject({ answered: 1, correct: 1 });
    expect(await countTests()).toBe(2);

    // Free practice still allows a fresh attempt after finishing one.
    const free = await tests.startTest(a.actor, lesson.publicId, later);
    await tests.submit(a.actor, free.sessionPublicId, token(), later);
    const again = await tests.startTest(a.actor, lesson.publicId, later);
    expect(again.sessionPublicId).not.toBe(free.sessionPublicId);
    expect(again.status).toBe('ACTIVE');

    // Legacy data (before this rule) with a newer ACTIVE Test on the same assignment:
    // the student sees the FINALIZED Test the teacher's completion reports.
    const assignmentRow = await prisma.lessonAssignment.findUniqueOrThrow({
      where: { publicId: submitted.id },
    });
    await prisma.studySession.update({
      where: { publicId: again.sessionPublicId },
      data: { assignmentId: assignmentRow.id },
    });
    const legacy = await tests.startTest(a.actor, lesson.publicId, later, submitted.id);
    expect(legacy.sessionPublicId).toBe(first.sessionPublicId);
    expect(legacy.status).toBe('FINALIZED');
  });
});
