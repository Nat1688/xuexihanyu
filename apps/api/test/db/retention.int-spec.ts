/**
 * M2c — historical retention against REAL PostgreSQL 17 (`clp_test` only).
 *
 * Deleting a lesson, learning item or learner that owns question snapshots /
 * graded answers must be REFUSED by the database (ON DELETE RESTRICT) and leave
 * the history intact; unused content can still be removed.
 */
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;

describeDb('M2c ON DELETE RESTRICT retention (PostgreSQL 17)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const actorIds: string[] = [];
  const courseIds: string[] = [];
  const itemIds: string[] = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  async function history() {
    const s = tag();
    const actor = await prisma.user.create({
      data: { login: `m2c-${s}`, loginNormalized: `m2c-${s}` },
    });
    actorIds.push(actor.id);
    const course = await prisma.course.create({
      data: { slug: `m2c-${s}`, title: 'M2c', authorId: actor.id },
    });
    courseIds.push(course.id);
    const unit = await prisma.unit.create({
      data: { slug: `u-${s}`, title: 'U', courseId: course.id },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: `l-${s}`, title: 'L', unitId: unit.id },
    });
    const item = await prisma.learningItem.create({
      data: { kind: 'VOCABULARY', simplified: '书', meaning: 'sách', authorId: actor.id },
    });
    itemIds.push(item.id);
    const session = await prisma.answerSession.create({
      data: {
        actorId: actor.id,
        lessonId: lesson.id,
        learningItemId: item.id,
        mode: 'VI_TO_ZH',
        format: 'TYPING',
        prompt: 'sách',
        answerKey: '书',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    await prisma.answerSubmission.create({
      data: {
        exerciseSessionId: session.id,
        submissionToken: `m2c-${s}`,
        submittedAnswer: '书',
        correct: true,
        feedback: 'CORRECT',
        expected: '书',
        received: '书',
      },
    });
    return { actor, course, unit, lesson, item, session };
  }

  afterAll(async () => {
    await prisma.answerSubmission.deleteMany({
      where: { exerciseSession: { actorId: { in: actorIds } } },
    });
    await prisma.answerSession.deleteMany({ where: { actorId: { in: actorIds } } });
    await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.learningItem.deleteMany({ where: { id: { in: itemIds } } });
    await prisma.user.deleteMany({ where: { id: { in: actorIds } } });
    await prisma.$disconnect();
  });

  it('refuses deleting a lesson (or its course) that owns question history', async () => {
    const h = await history();
    await expect(prisma.lesson.delete({ where: { id: h.lesson.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(prisma.course.delete({ where: { id: h.course.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    expect(await prisma.answerSession.count({ where: { id: h.session.id } })).toBe(1);
    expect(
      await prisma.answerSubmission.count({ where: { exerciseSessionId: h.session.id } }),
    ).toBe(1);
  });

  it('refuses deleting a learning item or a learner that owns question history', async () => {
    const h = await history();
    await expect(prisma.learningItem.delete({ where: { id: h.item.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(prisma.user.delete({ where: { id: h.actor.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    expect(
      await prisma.answerSubmission.count({ where: { exerciseSessionId: h.session.id } }),
    ).toBe(1);
  });

  it('refuses deleting a question snapshot that has a graded answer', async () => {
    const h = await history();
    await expect(
      prisma.answerSession.delete({ where: { id: h.session.id } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('still allows removing content that has no history', async () => {
    const s = tag();
    const author = await prisma.user.create({
      data: { login: `m2c-free-${s}`, loginNormalized: `m2c-free-${s}` },
    });
    actorIds.push(author.id);
    const course = await prisma.course.create({
      data: { slug: `m2c-free-${s}`, title: 'F', authorId: author.id },
    });
    const unit = await prisma.unit.create({ data: { slug: 'u', title: 'U', courseId: course.id } });
    await prisma.lesson.create({ data: { slug: 'l', title: 'L', unitId: unit.id } });
    await expect(prisma.course.delete({ where: { id: course.id } })).resolves.toBeTruthy();
  });
});
