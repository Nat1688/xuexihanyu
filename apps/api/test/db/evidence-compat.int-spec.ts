/**
 * M2a — cross-version evidence recovery against REAL PostgreSQL 17.
 *
 * Scenario (independent-review R3, failure point F2): a submission is stored,
 * its deterministic answer event is appended by ANOTHER application version
 * (different schemaVersion and extra metadata), and the process stops before
 * linking. Recovery under this version must adopt the stored event — never
 * rewrite it — while a genuine core mismatch still fails closed.
 *
 * Runs only against the isolated `clp_test` database (TEST_DATABASE_URL).
 */
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';
import { type ExerciseService } from '../../src/modules/exercise/application/exercise-service';
import { PrismaService } from '../../src/modules/foundation/prisma.service';
import { LearningEventService } from '../../src/modules/learning-events/application/learning-event-service';
import { PrismaLearningEventRepository } from '../../src/modules/learning-events/infrastructure/prisma-learning-event.repository';
import { MasteryService } from '../../src/modules/mastery/application/mastery-service';
import { PrismaMasteryDerivationLock } from '../../src/modules/mastery/infrastructure/prisma-mastery-derivation.lock';
import { PrismaMasteryEventReader } from '../../src/modules/mastery/infrastructure/prisma-mastery-event.reader';
import { PrismaMasteryProjectionRepository } from '../../src/modules/mastery/infrastructure/prisma-mastery-projection.repository';
import { type StudentContentReader } from '../../src/modules/student/application/student-ports';
import { StudentService } from '../../src/modules/student/application/student-service';
import { answerEvidencePublicId } from '../../src/modules/student/application/submission-pipeline';
import { StudentConflictError } from '../../src/modules/student/domain';
import { readLessonCompletions } from '../../src/modules/content/infrastructure/lesson-completion.reader';
import { PrismaAnswerSessionRepository } from '../../src/modules/student/infrastructure/prisma-answer-session.repository';
import { PrismaStudentProgressReader } from '../../src/modules/student/infrastructure/prisma-student-progress.reader';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;
const NOW = new Date('2026-11-28T10:00:00.000Z');

describeDb('M2a cross-version evidence recovery (PostgreSQL 17)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const db = prisma as unknown as PrismaService;
  const sessions = new PrismaAnswerSessionRepository(db);
  const events = new LearningEventService({ repository: new PrismaLearningEventRepository(db) });
  const mastery = new MasteryService({
    events: new PrismaMasteryEventReader(db),
    projections: new PrismaMasteryProjectionRepository(db),
    lock: new PrismaMasteryDerivationLock(db),
  });
  const actorIds: string[] = [];
  const itemIds: string[] = [];
  const courseIds: string[] = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function service(evidenceSchemaVersion?: 1 | 2): StudentService {
    const content: StudentContentReader = {
      listPublishedLessons: async () => [],
      listPublishedLessonItems: async () => [],
    };
    return new StudentService({
      content,
      progress: new PrismaStudentProgressReader(db),
      sessions,
      exercises: {} as ExerciseService,
      events,
      mastery,
      mode: 'VI_TO_ZH',
      format: 'TYPING',
      ...(evidenceSchemaVersion ? { evidenceSchemaVersion } : {}),
    });
  }

  /** Session + stored submission + a deterministic event written "by another version", unlinked. */
  async function f2(
    outcome: 'correct' | 'incorrect',
    metadata: Record<string, string>,
    existingVersion: 1 | 2 | null = 2,
  ) {
    const suffix = tag();
    const actor = await prisma.user.create({
      data: { login: `m2a-${suffix}`, loginNormalized: `m2a-${suffix}` },
    });
    actorIds.push(actor.id);
    const course = await prisma.course.create({
      data: { slug: `m2a-${suffix}`, title: 'M2a', authorId: actor.id },
    });
    courseIds.push(course.id);
    const unit = await prisma.unit.create({
      data: { slug: `u-${suffix}`, title: 'U', courseId: course.id },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: `l-${suffix}`, title: 'L', unitId: unit.id, visibility: 'PUBLISHED' },
    });
    const item = await prisma.learningItem.create({
      data: { kind: 'VOCABULARY', simplified: '好', meaning: 'tốt', authorId: actor.id },
    });
    itemIds.push(item.id);
    await prisma.lessonLearningItem.create({
      data: { lessonId: lesson.id, learningItemId: item.id },
    });
    const session = await prisma.answerSession.create({
      data: {
        actorId: actor.id,
        lessonId: lesson.id,
        learningItemId: item.id,
        mode: 'VI_TO_ZH',
        format: 'TYPING',
        prompt: 'tốt',
        answerKey: '好',
        expiresAt: new Date(NOW.getTime() + 3_600_000),
      },
    });
    const stored = await sessions.insertSubmission({
      sessionPublicId: session.publicId,
      submissionToken: `m2a-${suffix}`,
      submittedAnswer: '好',
      correct: true,
      feedback: 'CORRECT',
      expected: '好',
      received: '好',
      learningEventPublicId: null,
    });
    const eventPublicId = answerEvidencePublicId(session.publicId);
    // Written directly, as a future/rolled-back version would have written it.
    if (existingVersion !== null)
      await prisma.learningEvent.create({
        data: {
          publicId: eventPublicId,
          schemaVersion: existingVersion ?? 1,
          type: 'ANSWER_SUBMITTED',
          actorId: actor.id,
          lessonId: lesson.id,
          learningItemId: item.id,
          exerciseRef: session.publicId,
          occurredAt: stored.createdAt,
          metadata: { outcome, ...metadata },
        },
      });
    return {
      actorPublicId: actor.publicId,
      sessionPublicId: session.publicId,
      lessonPublicId: lesson.publicId,
      eventPublicId,
    };
  }

  afterAll(async () => {
    await prisma.masteryProjection.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.answerSubmission.deleteMany({
      where: { exerciseSession: { actorId: { in: actorIds } } },
    });
    await prisma.answerSession.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.learningEvent.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.learningItem.deleteMany({ where: { id: { in: itemIds } } });
    await prisma.user.deleteMany({ where: { id: { in: actorIds } } });
    await prisma.$disconnect();
  });

  it('adopts a compatible foreign-version event: COMPLETE, one event, original payload preserved', async () => {
    const f = await f2('correct', { format: 'TYPING', context: 'PRACTICE' });
    const before = await prisma.learningEvent.findUniqueOrThrow({
      where: { publicId: f.eventPublicId },
    });

    const result = await service().recoverResult(
      { publicId: f.actorPublicId, roles: ['STUDENT'] },
      f.sessionPublicId,
      NOW,
    );

    expect(result.integrityStatus).toBe('COMPLETE');
    const after = await prisma.learningEvent.findMany({
      where: { exerciseRef: f.sessionPublicId },
    });
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(before); // immutable: schemaVersion 2 + extra metadata kept
    const link = await prisma.answerSubmission.findFirstOrThrow({
      where: { exerciseSession: { publicId: f.sessionPublicId } },
    });
    expect(link.learningEventPublicId).toBe(f.eventPublicId);
    const projection = await prisma.masteryProjection.findMany({
      where: { actor: { publicId: f.actorPublicId } },
    });
    expect(projection).toHaveLength(1);
    expect(projection[0].state).toBe('LEARNING');
  });

  it('converges under 10 concurrent recoveries: one event, one link, no conflict', async () => {
    const f = await f2('correct', { format: 'TYPING' });
    const svc = service();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        svc.recoverResult(
          { publicId: f.actorPublicId, roles: ['STUDENT'] },
          f.sessionPublicId,
          NOW,
        ),
      ),
    );
    expect(results.every((r) => r.integrityStatus === 'COMPLETE')).toBe(true);
    expect(await prisma.learningEvent.count({ where: { exerciseRef: f.sessionPublicId } })).toBe(1);
  });

  it('fails closed when the stored event core differs (outcome), leaving evidence and link untouched', async () => {
    const f = await f2('incorrect', { format: 'TYPING' });
    await expect(
      service().recoverResult(
        { publicId: f.actorPublicId, roles: ['STUDENT'] },
        f.sessionPublicId,
        NOW,
      ),
    ).rejects.toBeInstanceOf(StudentConflictError);
    const link = await prisma.answerSubmission.findFirstOrThrow({
      where: { exerciseSession: { publicId: f.sessionPublicId } },
    });
    expect(link.learningEventPublicId).toBeNull();
    expect(await prisma.learningEvent.count({ where: { exerciseRef: f.sessionPublicId } })).toBe(1);
  });

  it('M2b: a v2-configured pipeline writes the deterministic v2 payload; completion and mastery read it', async () => {
    const f = await f2('correct', {}, null);
    const result = await service(2).recoverResult(
      { publicId: f.actorPublicId, roles: ['STUDENT'] },
      f.sessionPublicId,
      NOW,
    );
    expect(result.integrityStatus).toBe('COMPLETE');
    const row = await prisma.learningEvent.findUniqueOrThrow({
      where: { publicId: f.eventPublicId },
    });
    expect(row.schemaVersion).toBe(2);
    expect(row.metadata).toEqual({
      outcome: 'correct',
      format: 'TYPING',
      mode: 'VI_TO_ZH',
      context: 'PRACTICE',
    });
    const completion = await readLessonCompletions(prisma, [
      { studentId: f.actorPublicId, lessonId: f.lessonPublicId },
    ]);
    expect([...completion.values()][0]).toEqual({ total: 1, correct: 1, completed: true });
    const [projection] = await prisma.masteryProjection.findMany({
      where: { actor: { publicId: f.actorPublicId } },
    });
    expect(projection).toMatchObject({ state: 'LEARNING', ruleVersion: 1 });
  });

  it('M2b: a v2 writer adopts an existing legacy v1 event unchanged (mixed-version deployment)', async () => {
    const f = await f2('correct', {}, 1);
    const before = await prisma.learningEvent.findUniqueOrThrow({
      where: { publicId: f.eventPublicId },
    });
    const result = await service(2).recoverResult(
      { publicId: f.actorPublicId, roles: ['STUDENT'] },
      f.sessionPublicId,
      NOW,
    );
    expect(result.integrityStatus).toBe('COMPLETE');
    const after = await prisma.learningEvent.findUniqueOrThrow({
      where: { publicId: f.eventPublicId },
    });
    expect(after).toEqual(before);
    expect(after.schemaVersion).toBe(1);
  });
});
