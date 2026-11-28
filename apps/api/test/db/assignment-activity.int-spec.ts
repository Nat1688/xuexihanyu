/**
 * M6 — activity- and cycle-aware assignments against REAL PostgreSQL 17 (`clp_test`).
 *
 * Contract (research `independent-review-response/06` §5, PO option (b)):
 *   - LESSON (CP-06) completion is unchanged: identical to `readLessonCompletions`.
 *   - A LEARN assignment completes ONLY through a LEARN session linked to it.
 *     Today answers, unlinked Learn sessions and earlier evidence never complete it.
 *   - LESSON + LEARN for the same lesson coexist. A duplicate LEARN is refused
 *     unless `repeat` asks for the next cycle. LESSON never repeats (DB CHECK).
 *   - Bulk assignment covers the roster and is safely re-runnable.
 *   - A student can start Learn only for their OWN LEARN assignment of that
 *     lesson (uniform 404 otherwise).
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';
import { CourseAccessService } from '../../src/modules/admissions/course-access.service';
import { ClassroomRepository } from '../../src/modules/classrooms/classroom.repository';
import {
  completionKey,
  readLessonCompletions,
} from '../../src/modules/content/infrastructure/lesson-completion.reader';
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
import { StudentSessionNotFoundError } from '../../src/modules/student/domain';
import { PrismaAnswerSessionRepository } from '../../src/modules/student/infrastructure/prisma-answer-session.repository';
import { PrismaStudentContentReader } from '../../src/modules/student/infrastructure/prisma-student-content.reader';
import { PrismaStudentProgressReader } from '../../src/modules/student/infrastructure/prisma-student-progress.reader';
import { StudySessionService } from '../../src/modules/study/application/study-session.service';
import { PrismaStudySessionRepository } from '../../src/modules/study/infrastructure/prisma-study-session.repository';
import { TeacherService } from '../../src/modules/teacher/application/teacher-service';
import {
  TeacherAssignmentExistsError,
  TeacherInvalidInputError,
  TeacherNotFoundError,
} from '../../src/modules/teacher/domain/teacher-errors';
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

describeDb('M6 activity-aware assignments (PostgreSQL 17)', () => {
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
  const today = new StudentService({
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
  const classroom = new ClassroomRepository(db);

  const userIds: string[] = [];
  const courseIds: string[] = [];
  const itemIds: string[] = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  async function fixture() {
    const s = tag();
    const teacherRow = await prisma.user.create({
      data: { login: `m6t-${s}`, loginNormalized: `m6t-${s}`, state: 'ACTIVE' },
    });
    userIds.push(teacherRow.id);
    const course = await prisma.course.create({
      data: { slug: `m6-${s}`, title: 'M6', authorId: teacherRow.id, visibility: 'PUBLISHED' },
    });
    courseIds.push(course.id);
    const klass = await prisma.teachingClass.create({
      data: { ownerId: teacherRow.id, title: 'Lớp M6' },
    });
    const students: Array<{
      row: { id: string; publicId: string };
      actor: { publicId: string; roles: readonly ['STUDENT'] };
    }> = [];
    for (let i = 0; i < 2; i++) {
      const st = await prisma.user.create({
        data: {
          login: `m6s${i}-${s}`,
          loginNormalized: `m6s${i}-${s}`,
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
      students.push({ row: st, actor: { publicId: st.publicId, roles: ['STUDENT'] as const } });
    }
    const unit = await prisma.unit.create({
      data: { slug: 'u', title: 'U', courseId: course.id, visibility: 'PUBLISHED' },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: 'l', title: 'Bài M6', unitId: unit.id, visibility: 'PUBLISHED' },
    });
    for (const [position, [simplified, meaning]] of [
      ['你好', 'xin chào'],
      ['谢谢', 'cảm ơn'],
    ].entries()) {
      const item = await prisma.learningItem.create({
        data: { kind: 'VOCABULARY', simplified, meaning, authorId: teacherRow.id },
      });
      itemIds.push(item.id);
      await prisma.lessonLearningItem.create({
        data: { lessonId: lesson.id, learningItemId: item.id, position },
      });
    }
    const teacher = { publicId: teacherRow.publicId, roles: ['TEACHER'] as const };
    return { teacher, klass, lesson, students };
  }

  async function key(questionPublicId: string): Promise<string> {
    return (await prisma.answerSession.findUniqueOrThrow({ where: { publicId: questionPublicId } }))
      .answerKey;
  }

  async function finishLearn(
    actor: { publicId: string; roles: readonly ['STUDENT'] },
    lessonPublicId: string,
    assignmentPublicId: string | null,
  ) {
    const session = await study.startLearn(actor, lessonPublicId, NOW, assignmentPublicId);
    for (let i = 0; i < 12; i++) {
      const next = await study.next(actor, session.sessionPublicId, NOW);
      if (next.done) break;
      await study.answer(
        actor,
        session.sessionPublicId,
        next.question.questionPublicId,
        `m6-${randomUUID()}`,
        await key(next.question.questionPublicId),
        NOW,
      );
    }
    return study.getSession(actor, session.sessionPublicId, NOW);
  }

  /** Answer the lesson's items correctly through the legacy Today endpoint until complete. */
  async function todayAllCorrect(
    actor: { publicId: string; roles: readonly ['STUDENT'] },
    lessonPublicId: string,
  ) {
    for (let i = 0; i < 20; i++) {
      const done = await readLessonCompletions(prisma, [
        { studentId: actor.publicId, lessonId: lessonPublicId },
      ]);
      if (done.get(completionKey(actor.publicId, lessonPublicId))?.completed) return;
      const ex = await today.startLessonExercise(actor as never, lessonPublicId, NOW);
      await today.submitAnswer(
        actor as never,
        ex.sessionPublicId,
        `m6t-${randomUUID()}`,
        await key(ex.sessionPublicId),
        NOW,
      );
    }
    throw new Error('Today answers did not complete the lesson');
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

  it('uniqueness: LESSON + LEARN coexist; duplicate refused; repeat → next cycle; LESSON never repeats', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const studentId = students[0].row.publicId;
    const base = { studentId, lessonId: lesson.publicId };
    const lessonA = await teacherService.createAssignment(teacher, klass.publicId, base, NOW);
    expect(lessonA).toMatchObject({ activity: 'LESSON', cycle: 1 });
    await expect(
      teacherService.createAssignment(teacher, klass.publicId, base, NOW),
    ).rejects.toBeInstanceOf(TeacherAssignmentExistsError);

    const learn1 = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { ...base, activity: 'LEARN' },
      NOW,
    );
    expect(learn1).toMatchObject({ activity: 'LEARN', cycle: 1 });
    await expect(
      teacherService.createAssignment(teacher, klass.publicId, { ...base, activity: 'LEARN' }, NOW),
    ).rejects.toBeInstanceOf(TeacherAssignmentExistsError);
    const learn2 = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { ...base, activity: 'LEARN', repeat: true },
      NOW,
    );
    expect(learn2).toMatchObject({ activity: 'LEARN', cycle: 2 });

    await expect(
      teacherService.createAssignment(teacher, klass.publicId, { ...base, repeat: true }, NOW),
    ).rejects.toBeInstanceOf(TeacherInvalidInputError);
    await expect(
      teacherService.createAssignment(teacher, klass.publicId, { ...base, activity: 'TEST' }, NOW),
    ).rejects.toBeInstanceOf(TeacherInvalidInputError);
    // The DB itself refuses a repeated LESSON assignment.
    await expect(
      prisma.lessonAssignment.create({
        data: {
          classId: klass.id,
          studentId: students[0].row.id,
          lessonId: lesson.id,
          activityKind: 'LESSON',
          cycle: 2,
        },
      }),
    ).rejects.toThrow();
  });

  it('completion: LESSON unchanged; LEARN completes only through its own linked session', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a] = students;
    const base = { studentId: a.row.publicId, lessonId: lesson.publicId };
    const lessonA = await teacherService.createAssignment(teacher, klass.publicId, base, NOW);
    const learnA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { ...base, activity: 'LEARN' },
      NOW,
    );

    // Today evidence + an UNLINKED Learn session: the LESSON assignment completes
    // exactly as before; the LEARN assignment does not.
    await todayAllCorrect(a.actor, lesson.publicId);
    const free = await finishLearn(a.actor, lesson.publicId, null);
    expect(free.status).toBe('COMPLETED');
    let rows = await teacherService.listAssignments(teacher, klass.publicId, a.row.publicId);
    const legacy = await readLessonCompletions(prisma, [
      { studentId: a.row.publicId, lessonId: lesson.publicId },
    ]);
    const lessonRow = rows.find((r) => r.id === lessonA.id)!;
    expect(lessonRow.completion).toEqual(
      legacy.get(completionKey(a.row.publicId, lesson.publicId)),
    );
    expect(lessonRow.completion?.completed).toBe(true);
    expect(rows.find((r) => r.id === learnA.id)!.completion).toMatchObject({ completed: false });

    // Learn linked to the assignment completes it; teacher and student views agree.
    const linked = await finishLearn(a.actor, lesson.publicId, learnA.id);
    expect(linked).toMatchObject({ status: 'COMPLETED', assignmentPublicId: learnA.id });
    rows = await teacherService.listAssignments(teacher, klass.publicId, a.row.publicId);
    expect(rows.find((r) => r.id === learnA.id)!.completion).toEqual({
      total: 2,
      correct: 2,
      completed: true,
    });
    const mine = await classroom.assignments({ publicId: a.row.publicId } as never);
    expect(mine.find((r) => r.assignmentId === learnA.id)).toMatchObject({
      activity: 'LEARN',
      cycle: 1,
      completion: { completed: true },
    });
  });

  it('a free Learn session and an assignment Learn session resume separately', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a] = students;
    const learnA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'LEARN' },
      NOW,
    );
    const free = await study.startLearn(a.actor, lesson.publicId, NOW);
    const linked = await study.startLearn(a.actor, lesson.publicId, NOW, learnA.id);
    expect(linked.sessionPublicId).not.toBe(free.sessionPublicId);
    expect((await study.startLearn(a.actor, lesson.publicId, NOW, learnA.id)).sessionPublicId).toBe(
      linked.sessionPublicId,
    );
    expect((await study.startLearn(a.actor, lesson.publicId, NOW)).sessionPublicId).toBe(
      free.sessionPublicId,
    );
  });

  it('regression: concurrent starts converge on ONE active session (free and assignment)', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a] = students;
    const learnA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'LEARN' },
      NOW,
    );
    for (const assignmentId of [null, learnA.id]) {
      const started = await Promise.all(
        Array.from({ length: 6 }, () =>
          study.startLearn(a.actor, lesson.publicId, NOW, assignmentId),
        ),
      );
      expect(new Set(started.map((s) => s.sessionPublicId)).size).toBe(1);
    }
    expect(
      await prisma.studySession.count({ where: { actorId: a.row.id, status: 'ACTIVE' } }),
    ).toBe(2);
  });

  it('authorization: only the own LEARN assignment of that lesson (uniform 404)', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const [a, b] = students;
    const learnA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId, activity: 'LEARN' },
      NOW,
    );
    const lessonA = await teacherService.createAssignment(
      teacher,
      klass.publicId,
      { studentId: a.row.publicId, lessonId: lesson.publicId },
      NOW,
    );
    await expect(study.startLearn(b.actor, lesson.publicId, NOW, learnA.id)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(
      study.startLearn(a.actor, lesson.publicId, NOW, lessonA.id),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(
      study.startLearn(a.actor, lesson.publicId, NOW, randomUUID()),
    ).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    // Unenrolled students lose access to the assignment.
    await prisma.classEnrollment.deleteMany({ where: { studentId: a.row.id } });
    await expect(study.startLearn(a.actor, lesson.publicId, NOW, learnA.id)).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    expect(
      await prisma.studySession.count({
        where: { assignmentId: { not: null }, actorId: b.row.id },
      }),
    ).toBe(0);
  });

  it('bulk: assigns the roster, re-run skips, foreign students are refused', async () => {
    const { teacher, klass, lesson, students } = await fixture();
    const first = await teacherService.bulkAssign(
      teacher,
      klass.publicId,
      { lessonId: lesson.publicId, activity: 'LEARN' },
      NOW,
    );
    expect(first.created).toHaveLength(2);
    expect(first.created.every((r) => r.activity === 'LEARN' && r.cycle === 1)).toBe(true);
    const again = await teacherService.bulkAssign(
      teacher,
      klass.publicId,
      { lessonId: lesson.publicId, activity: 'LEARN' },
      NOW,
    );
    expect(again.created).toHaveLength(0);
    expect(again.skipped.map((s) => s.reason)).toEqual(['ALREADY_ASSIGNED', 'ALREADY_ASSIGNED']);
    const repeat = await teacherService.bulkAssign(
      teacher,
      klass.publicId,
      {
        lessonId: lesson.publicId,
        activity: 'LEARN',
        repeat: true,
        studentIds: [students[1].row.publicId],
      },
      NOW,
    );
    expect(repeat.created.map((r) => [r.studentId, r.cycle])).toEqual([
      [students[1].row.publicId, 2],
    ]);
    await expect(
      teacherService.bulkAssign(
        teacher,
        klass.publicId,
        { lessonId: lesson.publicId, studentIds: [randomUUID()] },
        NOW,
      ),
    ).rejects.toBeInstanceOf(TeacherNotFoundError);
    const other = await fixture();
    await expect(
      teacherService.bulkAssign(other.teacher, klass.publicId, { lessonId: lesson.publicId }, NOW),
    ).rejects.toBeInstanceOf(TeacherNotFoundError);
  });
});
