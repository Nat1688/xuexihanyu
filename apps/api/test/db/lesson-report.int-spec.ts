/**
 * M8 — teacher lesson report, targeted review and student lesson progress
 * against REAL PostgreSQL 17 (`clp_test`).
 *
 *   - The report covers ONLY the class roster (a student of another class with
 *     evidence on the same lesson is excluded). Another teacher gets 404. An
 *     unpublished, unassigned lesson gets 404.
 *   - The report shows Learn completion, Test scores, mastery and per-item
 *     accuracy, and flags weak items.
 *   - The report issues a constant number of queries regardless of roster size.
 *   - Targeted review: LEARN/TEST assignments restricted to focus items. Items
 *     outside the lesson are refused, and the Learn/Test sessions contain only
 *     the focus items.
 *   - Student lesson progress is own-data only; no course access → 404.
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
import { StudentSessionNotFoundError } from '../../src/modules/student/domain';
import { PrismaAnswerSessionRepository } from '../../src/modules/student/infrastructure/prisma-answer-session.repository';
import { PrismaStudentContentReader } from '../../src/modules/student/infrastructure/prisma-student-content.reader';
import { LessonProgressService } from '../../src/modules/study/application/lesson-progress.service';
import { StudySessionService } from '../../src/modules/study/application/study-session.service';
import { TestSessionService } from '../../src/modules/study/application/test-session.service';
import { PrismaStudySessionRepository } from '../../src/modules/study/infrastructure/prisma-study-session.repository';
import { PrismaTestSessionRepository } from '../../src/modules/study/infrastructure/prisma-test-session.repository';
import { TeacherService } from '../../src/modules/teacher/application/teacher-service';
import {
  TeacherInvalidInputError,
  TeacherNotFoundError,
} from '../../src/modules/teacher/domain/teacher-errors';
import {
  PrismaTeacherAssignmentRepository,
  PrismaTeacherClassRepository,
  PrismaTeacherEnrollmentRepository,
  PrismaTeacherEvidenceReader,
  PrismaTeacherNoteRepository,
  PrismaTeacherReportReader,
} from '../../src/modules/teacher/infrastructure';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;
const NOW = new Date('2026-11-28T09:00:00.000Z');
type Actor = { publicId: string; roles: readonly ['STUDENT'] };

describeDb('M8 lesson report and targeted review (PostgreSQL 17)', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_URL } },
    log: [{ emit: 'event', level: 'query' }],
  });
  let queries = 0;
  prisma.$on('query' as never, () => {
    queries += 1;
  });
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
  const pipeline = new SubmissionPipeline({
    sessions: answers,
    events,
    mastery,
    evidenceSchemaVersion: 2,
  });
  const learn = new StudySessionService({ studies, content, exercises, answers, pipeline });
  const tests = new TestSessionService({
    tests: new PrismaTestSessionRepository(db),
    studies,
    content,
    exercises,
    answers,
    pipeline,
  });
  const progress = new LessonProgressService({ content, studies });
  const teacherService = new TeacherService({
    classes: new PrismaTeacherClassRepository(db),
    enrollments: new PrismaTeacherEnrollmentRepository(db),
    assignments: new PrismaTeacherAssignmentRepository(db),
    evidence: new PrismaTeacherEvidenceReader(db),
    notes: new PrismaTeacherNoteRepository(db),
    reports: new PrismaTeacherReportReader(db),
  });

  const userIds: string[] = [];
  const courseIds: string[] = [];
  const itemIds: string[] = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const token = () => `tok-${randomUUID()}`;

  async function user(prefix: string, role?: 'STUDENT') {
    const s = tag();
    const u = await prisma.user.create({
      data: {
        login: `${prefix}-${s}`,
        loginNormalized: `${prefix}-${s}`,
        state: 'ACTIVE',
        ...(role ? { roles: { create: { role } } } : {}),
      },
    });
    userIds.push(u.id);
    return u;
  }

  async function fixture(studentCount = 2) {
    const teacherRow = await user('m8t');
    const course = await prisma.course.create({
      data: { slug: `m8-${tag()}`, title: 'M8', authorId: teacherRow.id, visibility: 'PUBLISHED' },
    });
    courseIds.push(course.id);
    const klass = await prisma.teachingClass.create({
      data: { ownerId: teacherRow.id, title: 'Lớp M8' },
    });
    const other = await prisma.teachingClass.create({
      data: { ownerId: teacherRow.id, title: 'Lớp khác' },
    });
    const enroll = async (classId: string) => {
      const st = await user('m8s', 'STUDENT');
      await prisma.classEnrollment.create({ data: { classId, studentId: st.id } });
      await prisma.courseApplication.create({
        data: {
          studentId: st.id,
          courseId: course.id,
          status: 'APPROVED',
          decidedAt: NOW,
          reviewerId: teacherRow.id,
          classId,
        },
      });
      return { row: st, actor: { publicId: st.publicId, roles: ['STUDENT'] } as Actor };
    };
    const students: Array<{ row: { id: string; publicId: string }; actor: Actor }> = [];
    for (let i = 0; i < studentCount; i++) students.push(await enroll(klass.id));
    const outsider = await enroll(other.id);
    const unit = await prisma.unit.create({
      data: { slug: 'u', title: 'U', courseId: course.id, visibility: 'PUBLISHED' },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: 'l', title: 'Bài M8', unitId: unit.id, visibility: 'PUBLISHED' },
    });
    const draft = await prisma.lesson.create({
      data: { slug: 'd', title: 'Nháp', unitId: unit.id, visibility: 'DRAFT', position: 1 },
    });
    const items: Array<{ id: string; publicId: string }> = [];
    for (const [position, [simplified, meaning]] of [
      ['你好', 'xin chào'],
      ['谢谢', 'cảm ơn'],
      ['学生', 'học sinh'],
    ].entries()) {
      const item = await prisma.learningItem.create({
        data: { kind: 'VOCABULARY', simplified, meaning, pinyin: 'p', authorId: teacherRow.id },
      });
      itemIds.push(item.id);
      items.push(item);
      await prisma.lessonLearningItem.create({
        data: { lessonId: lesson.id, learningItemId: item.id, position },
      });
    }
    return {
      teacher: { publicId: teacherRow.publicId, roles: ['TEACHER'] as const },
      klass,
      lesson,
      draft,
      items,
      students,
      outsider,
    };
  }

  async function keyOf(qid: string) {
    return (await prisma.answerSession.findUniqueOrThrow({ where: { publicId: qid } })).answerKey;
  }

  async function finishLearn(actor: Actor, lessonId: string, assignmentId: string | null) {
    const s = await learn.startLearn(actor, lessonId, NOW, assignmentId);
    for (let i = 0; i < 12; i++) {
      const next = await learn.next(actor, s.sessionPublicId, NOW);
      if (next.done) break;
      await learn.answer(
        actor,
        s.sessionPublicId,
        next.question.questionPublicId,
        token(),
        await keyOf(next.question.questionPublicId),
        NOW,
      );
    }
    return learn.getSession(actor, s.sessionPublicId, NOW);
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

  it('report: roster-only, Learn/Test/mastery per student, weak items, authorization', async () => {
    const { teacher, klass, lesson, draft, students, outsider } = await fixture();
    const [a, b] = students;
    const learnA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'LEARN' },
      NOW,
    );
    await finishLearn(a.actor, lesson.publicId, learnA.id);
    // b takes a Test answering nothing correctly (all wrong typed / blank).
    const tb = await tests.startTest(b.actor, lesson.publicId, NOW, null, {
      questionCount: 3,
      formats: ['TYPING'],
    });
    for (const q of tb.questions)
      await tests.saveDraft(b.actor, tb.sessionPublicId, q.questionPublicId, '错', NOW);
    await tests.submit(b.actor, tb.sessionPublicId, token(), NOW);
    // The outsider (another class) studies the same lesson: must not appear.
    await finishLearn(outsider.actor, lesson.publicId, null);

    const report = await teacherService.lessonReport(teacher, klass.publicId, lesson.publicId, NOW);
    expect(report.rosterSize).toBe(2);
    expect(report.students.map((s) => s.studentId).sort()).toEqual(
      [a.row.publicId, b.row.publicId].sort(),
    );
    expect(report.matrix.every((m) => m.studentId !== outsider.row.publicId)).toBe(true);
    const ra = report.students.find((s) => s.studentId === a.row.publicId)!;
    expect(ra.learn).toEqual({ assigned: 1, completed: 1 });
    expect(ra.mastery.items).toBe(3);
    expect(ra.mastery.LEARNING).toBe(3); // one Learn session = one credit (rule v2)
    const rb = report.students.find((s) => s.studentId === b.row.publicId)!;
    expect(rb.test.latest).toMatchObject({ correct: 0, total: 3, percent: 0 });
    expect(rb.accuracy).toBe(0);
    for (const item of report.items) {
      // a: 2 correct (MCQ + typing); b: 1 wrong ASSESSMENT answer.
      expect(item).toMatchObject({
        attempts: 3,
        correct: 2,
        assessmentAttempts: 1,
        assessmentAccuracy: 0,
      });
      expect(item.weak).toBe(true); // 1 of 2 students who studied it is still LEARNING/NEW
    }

    const stranger = await user('m8x');
    await expect(
      teacherService.lessonReport(
        { publicId: stranger.publicId, roles: ['TEACHER'] },
        klass.publicId,
        lesson.publicId,
        NOW,
      ),
    ).rejects.toBeInstanceOf(TeacherNotFoundError);
    await expect(
      teacherService.lessonReport(teacher, klass.publicId, draft.publicId, NOW),
    ).rejects.toBeInstanceOf(TeacherNotFoundError);
    await expect(
      teacherService.lessonReport(teacher, klass.publicId, randomUUID(), NOW),
    ).rejects.toBeInstanceOf(TeacherNotFoundError);
  });

  it('report issues a constant number of queries regardless of roster size', async () => {
    const counts: number[] = [];
    for (const size of [2, 8]) {
      const { teacher, klass, lesson, students } = await fixture(size);
      for (const s of students.slice(0, 2)) await finishLearn(s.actor, lesson.publicId, null);
      queries = 0;
      await teacherService.lessonReport(teacher, klass.publicId, lesson.publicId, NOW);
      counts.push(queries);
    }
    expect(counts[0]).toBe(counts[1]);
    expect(counts[0]).toBeLessThanOrEqual(15);
  });

  it('targeted review: focus items restrict Learn and Test; foreign items are refused', async () => {
    const { teacher, klass, lesson, items, students } = await fixture(1);
    const [a] = students;
    const focus = [items[1].publicId];
    await expect(
      teacherService.createAssignment(
        teacher,
        klass.publicId,
        {
          studentId: a.row.publicId,
          lessonId: lesson.publicId,
          activity: 'LEARN',
          focusItemIds: [randomUUID()],
        },
        NOW,
      ),
    ).rejects.toBeInstanceOf(TeacherInvalidInputError);
    await expect(
      teacherService.createAssignment(
        teacher,
        klass.publicId,
        { studentId: a.row.publicId, lessonId: lesson.publicId, focusItemIds: focus },
        NOW,
      ),
    ).rejects.toBeInstanceOf(TeacherInvalidInputError);

    const bulk = await teacherService.bulkAssign(
      teacher,
      klass.publicId,
      { lessonId: lesson.publicId, activity: 'LEARN', focusItemIds: focus },
      NOW,
    );
    const learnA = bulk.created[0];
    const session = await finishLearn(a.actor, lesson.publicId, learnA.id);
    expect(session).toMatchObject({
      status: 'COMPLETED',
      progress: { totalItems: 1, doneItems: 1 },
    });

    const testA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      {
        studentId: a.row.publicId,
        lessonId: lesson.publicId,
        activity: 'TEST',
        focusItemIds: focus,
        testConfig: { questionCount: 10 },
      },
      NOW,
    );
    const t = await tests.startTest(a.actor, lesson.publicId, NOW, testA.id);
    expect(t.questions).toHaveLength(1);
    const row = await prisma.answerSession.findUniqueOrThrow({
      where: { publicId: t.questions[0].questionPublicId },
      include: { learningItem: true },
    });
    expect(row.learningItem.publicId).toBe(items[1].publicId);
  });

  it('student lesson progress: own mastery and Test scores; no access → 404', async () => {
    const { lesson, students, outsider } = await fixture(1);
    const [a] = students;
    await finishLearn(a.actor, lesson.publicId, null);
    const t = await tests.startTest(a.actor, lesson.publicId, NOW, null, {
      questionCount: 2,
      formats: ['TYPING'],
    });
    await tests.saveDraft(
      a.actor,
      t.sessionPublicId,
      t.questions[0].questionPublicId,
      await keyOf(t.questions[0].questionPublicId),
      NOW,
    );
    await tests.submit(a.actor, t.sessionPublicId, token(), NOW);

    const view = await progress.forLesson(a.actor, lesson.publicId);
    expect(view.items).toHaveLength(3);
    expect(view.summary.LEARNING + view.summary.FAMILIAR + view.summary.MASTERED).toBe(3);
    expect(view.learnCompleted).toBe(1);
    expect(view.tests).toEqual([
      expect.objectContaining({
        sessionPublicId: t.sessionPublicId,
        correct: 1,
        total: 2,
        percent: 50,
      }),
    ]);
    // The outsider's own view does not include a's data.
    const theirs = await progress.forLesson(outsider.actor, lesson.publicId);
    expect(theirs.tests).toEqual([]);
    expect(theirs.learnCompleted).toBe(0);
    // A student without course access gets 404.
    const nobody = await user('m8n', 'STUDENT');
    await expect(
      progress.forLesson({ publicId: nobody.publicId, roles: ['STUDENT'] }, lesson.publicId),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
  });
});
