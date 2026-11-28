/**
 * M4 — Learn study sessions end-to-end against REAL PostgreSQL 17 (`clp_test`).
 *
 * Real adapters throughout: course access, published content, CP-02 generation,
 * question snapshots/submissions, the shared SubmissionPipeline (evidence v2),
 * advisory-lock mastery derivation, and optimistic study-session state.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';
import { CourseAccessService } from '../../src/modules/admissions/course-access.service';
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
  StudentSessionNotFoundError,
} from '../../src/modules/student/domain';
import { PrismaAnswerSessionRepository } from '../../src/modules/student/infrastructure/prisma-answer-session.repository';
import { PrismaStudentContentReader } from '../../src/modules/student/infrastructure/prisma-student-content.reader';
import { PrismaStudentProgressReader } from '../../src/modules/student/infrastructure/prisma-student-progress.reader';
import { StudySessionService } from '../../src/modules/study/application/study-session.service';
import { PrismaStudySessionRepository } from '../../src/modules/study/infrastructure/prisma-study-session.repository';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;
const NOW = new Date('2026-11-28T09:00:00.000Z');
const VOCAB = [
  ['你好', 'nǐ hǎo', 'xin chào'],
  ['谢谢', 'xièxie', 'cảm ơn'],
  ['老师', 'lǎoshī', 'giáo viên'],
  ['学生', 'xuéshēng', 'học sinh'],
];

describeDb('M4 Learn study sessions (PostgreSQL 17)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const db = prisma as unknown as PrismaService;
  const answers = new PrismaAnswerSessionRepository(db);
  const events = new LearningEventService({ repository: new PrismaLearningEventRepository(db) });
  const mastery = new MasteryService({
    events: new PrismaMasteryEventReader(db),
    projections: new PrismaMasteryProjectionRepository(db),
    lock: new PrismaMasteryDerivationLock(db),
  });
  const content = new PrismaStudentContentReader(db, new CourseAccessService(db));
  const exercises = new ExerciseService({ content: new PrismaExerciseContentReader(db) });
  const study = new StudySessionService({
    studies: new PrismaStudySessionRepository(db),
    content,
    exercises,
    answers,
    pipeline: new SubmissionPipeline({
      sessions: answers,
      events,
      mastery,
      evidenceSchemaVersion: 2,
    }),
  });
  const legacy = new StudentService({
    content,
    progress: new PrismaStudentProgressReader(db),
    sessions: answers,
    exercises,
    events,
    mastery,
  });
  const actorIds: string[] = [];
  const courseIds: string[] = [];
  const itemIds: string[] = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  async function fixture(itemCount = 2) {
    const s = tag();
    const teacher = await prisma.user.create({
      data: { login: `m4t-${s}`, loginNormalized: `m4t-${s}`, state: 'ACTIVE' },
    });
    const student = await prisma.user.create({
      data: {
        login: `m4s-${s}`,
        loginNormalized: `m4s-${s}`,
        state: 'ACTIVE',
        roles: { create: { role: 'STUDENT' } },
      },
    });
    actorIds.push(teacher.id, student.id);
    const course = await prisma.course.create({
      data: { slug: `m4-${s}`, title: 'M4', authorId: teacher.id, visibility: 'PUBLISHED' },
    });
    courseIds.push(course.id);
    const klass = await prisma.teachingClass.create({
      data: { ownerId: teacher.id, title: 'Lớp M4' },
    });
    await prisma.courseApplication.create({
      data: {
        studentId: student.id,
        courseId: course.id,
        status: 'APPROVED',
        decidedAt: NOW,
        reviewerId: teacher.id,
        classId: klass.id,
      },
    });
    const unit = await prisma.unit.create({
      data: { slug: 'u', title: 'U', courseId: course.id, visibility: 'PUBLISHED' },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: 'l', title: 'L', unitId: unit.id, visibility: 'PUBLISHED' },
    });
    for (const [position, [simplified, pinyin, meaning]] of VOCAB.slice(0, itemCount).entries()) {
      const item = await prisma.learningItem.create({
        data: { kind: 'VOCABULARY', simplified, pinyin, meaning, authorId: teacher.id },
      });
      itemIds.push(item.id);
      await prisma.lessonLearningItem.create({
        data: { lessonId: lesson.id, learningItemId: item.id, position },
      });
    }
    return { actor: { publicId: student.publicId, roles: ['STUDENT'] as const }, lesson, student };
  }

  /** Answer correctly by reading the server-side key (test-only shortcut). */
  async function correctAnswer(questionPublicId: string): Promise<string> {
    const row = await prisma.answerSession.findUniqueOrThrow({
      where: { publicId: questionPublicId },
    });
    return row.answerKey;
  }

  afterAll(async () => {
    await prisma.masteryProjection.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.answerSubmission.deleteMany({
      where: { exerciseSession: { actorId: { in: actorIds } } },
    });
    await prisma.answerSession.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.studySession.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.learningEvent.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.courseApplication.deleteMany({ where: { studentId: { in: actorIds } } });
    await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.teachingClass.deleteMany({ where: { ownerId: { in: actorIds } } });
    await prisma.learningItem.deleteMany({ where: { id: { in: itemIds } } });
    await prisma.userRoleAssignment.deleteMany({ where: { userId: { in: actorIds } } });
    await prisma.user.deleteMany({ where: { id: { in: actorIds } } });
    await prisma.$disconnect();
  });

  it('completes a Learn session: MCQ then typing per item, evidence v2 with LEARN context, one event per answer', async () => {
    const { actor, lesson, student } = await fixture(2);
    const session = await study.startLearn(actor, lesson.publicId, NOW);
    expect(session).toMatchObject({
      kind: 'LEARN',
      status: 'ACTIVE',
      progress: { totalItems: 2, doneItems: 0 },
    });
    // Starting again resumes the same ACTIVE session.
    expect((await study.startLearn(actor, lesson.publicId, NOW)).sessionPublicId).toBe(
      session.sessionPublicId,
    );

    const formats: string[] = [];
    let last;
    for (let i = 0; i < 10; i += 1) {
      const next = await study.next(actor, session.sessionPublicId, NOW);
      if (next.done) break;
      formats.push(`${next.question.format}:${next.question.mode}`);
      expect(JSON.stringify(next)).not.toContain('answerKey');
      last = await study.answer(
        actor,
        session.sessionPublicId,
        next.question.questionPublicId,
        `m4-${randomUUID()}`,
        await correctAnswer(next.question.questionPublicId),
        NOW,
      );
      expect(last.correct).toBe(true);
    }
    expect(formats).toEqual([
      'MULTIPLE_CHOICE:ZH_TO_VI',
      'MULTIPLE_CHOICE:ZH_TO_VI',
      'TYPING:VI_TO_ZH',
      'TYPING:VI_TO_ZH',
    ]);
    expect(last?.session).toMatchObject({
      status: 'COMPLETED',
      endReason: 'COMPLETED',
      progress: { doneItems: 2 },
    });
    const evidence = await prisma.learningEvent.findMany({
      where: { actorId: student.id },
      orderBy: { occurredAt: 'asc' },
    });
    expect(evidence).toHaveLength(4);
    for (const event of evidence) {
      expect(event.schemaVersion).toBe(2);
      expect(event.metadata).toMatchObject({
        context: 'PRACTICE',
        activity: 'LEARN',
        studySessionRef: session.sessionPublicId,
      });
    }
    expect(await prisma.masteryProjection.count({ where: { actorId: student.id } })).toBe(2);
  });

  it('concurrent next() converges on one question; replaying an answer is idempotent; a different token is refused', async () => {
    const { actor, lesson, student } = await fixture(2);
    const session = await study.startLearn(actor, lesson.publicId, NOW);
    const nexts = await Promise.all(
      Array.from({ length: 6 }, () => study.next(actor, session.sessionPublicId, NOW)),
    );
    const ids = new Set(nexts.map((n) => (n.done ? null : n.question.questionPublicId)));
    expect(ids.size).toBe(1);
    const qid = [...ids][0]!;
    expect(
      await prisma.answerSession.count({
        where: { studySession: { publicId: session.sessionPublicId } },
      }),
    ).toBe(1);

    const token = `m4-${randomUUID()}`;
    const answer = await correctAnswer(qid);
    const [a, b] = await Promise.all([
      study.answer(actor, session.sessionPublicId, qid, token, answer, NOW),
      study.answer(actor, session.sessionPublicId, qid, token, answer, NOW),
    ]);
    expect(a.correct && b.correct).toBe(true);
    const replay = await study.answer(actor, session.sessionPublicId, qid, token, answer, NOW);
    expect(replay.session.progress.questionsAnswered).toBe(1);
    expect(await prisma.learningEvent.count({ where: { actorId: student.id } })).toBe(1);
    await expect(
      study.answer(actor, session.sessionPublicId, qid, `m4-${randomUUID()}`, answer, NOW),
    ).rejects.toBeInstanceOf(StudentAlreadyAnsweredError);
  });

  it('keeps Learn questions out of the legacy single-question endpoints and other learners', async () => {
    const { actor, lesson } = await fixture(1);
    const other = await fixture(1);
    const session = await study.startLearn(actor, lesson.publicId, NOW);
    const next = await study.next(actor, session.sessionPublicId, NOW);
    if (next.done) throw new Error('expected a question');
    const qid = next.question.questionPublicId;

    await expect(legacy.getExercise(actor, qid, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(
      legacy.submitAnswer(actor, qid, `m4-${randomUUID()}`, await correctAnswer(qid), NOW),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(legacy.getResult(actor, qid, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(study.next(other.actor, session.sessionPublicId, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(
      study.answer(other.actor, session.sessionPublicId, qid, `m4-${randomUUID()}`, 'x', NOW),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    expect(
      await prisma.answerSubmission.count({ where: { exerciseSession: { publicId: qid } } }),
    ).toBe(0);
  });

  it('expires after 24 hours: the session is abandoned and no new questions are issued', async () => {
    const { actor, lesson } = await fixture(1);
    const session = await study.startLearn(actor, lesson.publicId, NOW);
    const later = new Date(NOW.getTime() + 24 * 3600 * 1000 + 1);
    const next = await study.next(actor, session.sessionPublicId, later);
    expect(next).toMatchObject({
      done: true,
      session: { status: 'ABANDONED', endReason: 'EXPIRED' },
    });
    // A new start after expiry creates a fresh session.
    const fresh = await study.startLearn(actor, lesson.publicId, later);
    expect(fresh.sessionPublicId).not.toBe(session.sessionPublicId);
  });

  it('refuses learners without course access with the same 404', async () => {
    const { lesson } = await fixture(1);
    const outsider = await fixture(1);
    await expect(study.startLearn(outsider.actor, lesson.publicId, NOW)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
  });
});
