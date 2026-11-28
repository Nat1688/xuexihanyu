/**
 * M5 integration (isolated clp_test only): derive performance and rule v2.
 *
 *   - O1: the batched reference resolution returns exactly the same events as
 *     the stored rows (public ids of actor, lesson and item; null refs kept).
 *   - O2: item-scoped refold writes rows IDENTICAL to a full actor refold, under
 *     rule v1 and rule v2, including late-arriving (historical) evidence.
 *   - The per-submission derive issues a CONSTANT number of queries (≤ 20),
 *     independent of the learner's event count.
 *   - Rule switch and rollback: replay at v2 writes rule_version 2; replay back
 *     at v1 reproduces the original v1 rows exactly. Events are never modified.
 *   - The M5 index exists.
 */
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';
import { PrismaService } from '../../src/modules/foundation/prisma.service';
import { MasteryService } from '../../src/modules/mastery/application/mastery-service';
import { PrismaMasteryDerivationLock } from '../../src/modules/mastery/infrastructure/prisma-mastery-derivation.lock';
import { PrismaMasteryEventReader } from '../../src/modules/mastery/infrastructure/prisma-mastery-event.reader';
import { PrismaMasteryProjectionRepository } from '../../src/modules/mastery/infrastructure/prisma-mastery-projection.repository';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;

describeDb('M5 mastery derive performance and rule v2 (clp_test)', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_URL } },
    log: [{ emit: 'event', level: 'query' }],
  });
  let queries = 0;
  prisma.$on('query' as never, () => {
    queries += 1;
  });

  const NOW = new Date('2026-11-28T00:00:00.000Z');
  const users: string[] = [];
  const items: string[] = [];
  let author: { id: string };
  let course: { id: string };
  let unit: { id: string };
  let lesson: { id: string; publicId: string };

  const tag = (): string => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function service(ruleVersion: 1 | 2 = 1): MasteryService {
    const client = prisma as unknown as PrismaService;
    return new MasteryService({
      events: new PrismaMasteryEventReader(client),
      projections: new PrismaMasteryProjectionRepository(client),
      lock: new PrismaMasteryDerivationLock(client),
      ruleVersion,
    });
  }

  async function makeUser(): Promise<{ id: string; publicId: string }> {
    const t = tag();
    const u = await prisma.user.create({ data: { login: `m5-${t}`, loginNormalized: `m5-${t}` } });
    users.push(u.id);
    return u;
  }

  async function makeItems(n: number): Promise<Array<{ id: string; publicId: string }>> {
    const out: Array<{ id: string; publicId: string }> = [];
    for (let i = 0; i < n; i++) {
      const it = await prisma.learningItem.create({
        data: { kind: 'VOCABULARY', simplified: `字${i}`, authorId: author.id },
      });
      items.push(it.id);
      out.push(it);
    }
    return out;
  }

  interface Spec {
    item: string;
    at: number;
    outcome: 'correct' | 'incorrect';
    v2?: { format: string; context: string; session?: string };
  }

  async function addEvents(actorId: string, specs: readonly Spec[]): Promise<void> {
    await prisma.learningEvent.createMany({
      data: specs.map((s) => ({
        type: 'ANSWER_SUBMITTED' as const,
        schemaVersion: s.v2 ? 2 : 1,
        actorId,
        lessonId: lesson.id,
        learningItemId: s.item,
        occurredAt: new Date(s.at),
        metadata: s.v2
          ? {
              outcome: s.outcome,
              format: s.v2.format,
              mode: s.v2.format === 'TYPING' ? 'VI_TO_ZH' : 'ZH_TO_VI',
              context: s.v2.context,
              activity: s.v2.session ? 'LEARN' : 'TODAY',
              ...(s.v2.session ? { studySessionRef: s.v2.session } : {}),
            }
          : { outcome: s.outcome },
      })),
    });
  }

  /** Deterministic mixed history over several items and days. */
  function mixedHistory(itemIds: readonly string[], n: number): Spec[] {
    const base = Date.UTC(2026, 5, 1);
    const out: Spec[] = [];
    for (let i = 0; i < n; i++) {
      const legacy = i % 5 === 0;
      out.push({
        item: itemIds[i % itemIds.length],
        at: base + i * 7 * 3_600_000,
        outcome: (i * 7) % 10 < 7 ? 'correct' : 'incorrect',
        v2: legacy
          ? undefined
          : {
              format: i % 3 === 0 ? 'MULTIPLE_CHOICE' : 'TYPING',
              context: i % 4 === 0 ? 'ASSESSMENT' : 'PRACTICE',
              session: i % 2 === 0 ? `s-${Math.floor(i / 6)}` : undefined,
            },
      });
    }
    return out;
  }

  async function rowsOf(actorId: string): Promise<unknown[]> {
    return prisma.masteryProjection.findMany({
      where: { actorId },
      orderBy: { learningItemId: 'asc' },
      select: {
        learningItemId: true,
        state: true,
        dueAt: true,
        ruleVersion: true,
        consecutiveCorrect: true,
        latestOutcomeLapsed: true,
        sourceLastEventAt: true,
        sourceLastEventId: true,
        recomputedAt: true,
      },
    });
  }

  async function eventsSnapshot(actorId: string): Promise<unknown[]> {
    return prisma.learningEvent.findMany({ where: { actorId }, orderBy: { id: 'asc' } });
  }

  beforeAll(async () => {
    const t = tag();
    author = await prisma.user.create({ data: { login: `m5a-${t}`, loginNormalized: `m5a-${t}` } });
    users.push(author.id);
    course = await prisma.course.create({
      data: { slug: `m5-${t}`, title: 'M5', visibility: 'PUBLISHED', authorId: author.id },
    });
    unit = await prisma.unit.create({
      data: { courseId: course.id, slug: 'u', title: 'U', visibility: 'PUBLISHED' },
    });
    lesson = await prisma.lesson.create({
      data: { unitId: unit.id, slug: 'l', title: 'L', visibility: 'PUBLISHED' },
    });
  });

  afterAll(async () => {
    await prisma.masteryProjection.deleteMany({ where: { actorId: { in: users } } });
    await prisma.learningEvent.deleteMany({ where: { actorId: { in: users } } });
    await prisma.lesson.deleteMany({ where: { id: lesson.id } });
    await prisma.unit.deleteMany({ where: { id: unit.id } });
    await prisma.course.deleteMany({ where: { id: course.id } });
    await prisma.learningItem.deleteMany({ where: { id: { in: items } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('O1: batched reference resolution returns the stored public ids', async () => {
    const actor = await makeUser();
    const [a, b] = await makeItems(2);
    await addEvents(actor.id, [
      { item: a.id, at: Date.UTC(2026, 0, 1), outcome: 'correct' },
      { item: b.id, at: Date.UTC(2026, 0, 2), outcome: 'incorrect' },
      { item: a.id, at: Date.UTC(2026, 0, 3), outcome: 'correct' },
    ]);
    await prisma.learningEvent.create({
      data: {
        type: 'LESSON_STARTED',
        schemaVersion: 1,
        actorId: actor.id,
        lessonId: lesson.id,
        occurredAt: new Date(Date.UTC(2026, 0, 4)),
      },
    });
    const reader = new PrismaMasteryEventReader(prisma as unknown as PrismaService);
    const listed = await reader.listByActor(actor.publicId);
    expect(
      listed.map((e) => [e.actorPublicId, e.refs.lessonPublicId, e.refs.learningItemPublicId]),
    ).toEqual([
      [actor.publicId, lesson.publicId, a.publicId],
      [actor.publicId, lesson.publicId, b.publicId],
      [actor.publicId, lesson.publicId, a.publicId],
      [actor.publicId, lesson.publicId, null],
    ]);
    const scoped = await reader.listByActorItems(actor.publicId, [b.publicId]);
    expect(scoped.map((e) => e.refs.learningItemPublicId)).toEqual([b.publicId]);
    const all = await reader.listAll();
    expect(all.filter((e) => e.actorPublicId === actor.publicId)).toEqual(listed);
  });

  it.each([1, 2] as const)(
    'O2: item-scoped refold equals full refold (rule v%s, late evidence included)',
    async (ruleVersion) => {
      const actor = await makeUser();
      const its = await makeItems(4);
      const history = mixedHistory(
        its.map((i) => i.id),
        60,
      );
      // Deliver the first 50 now and 10 historical events "late".
      await addEvents(actor.id, history.slice(0, 50));
      const svc = service(ruleVersion);
      for (const it of its) {
        await svc.deriveForActor(actor.publicId, NOW, { learningItemPublicIds: [it.publicId] });
      }
      await addEvents(
        actor.id,
        history.slice(50).map((s) => ({ ...s, at: s.at - 40 * 86_400_000 })),
      );
      for (const it of its) {
        await svc.deriveForActor(actor.publicId, NOW, { learningItemPublicIds: [it.publicId] });
      }
      const scoped = await rowsOf(actor.id);
      const before = await eventsSnapshot(actor.id);

      await prisma.masteryProjection.deleteMany({ where: { actorId: actor.id } });
      await svc.deriveForActor(actor.publicId, NOW);
      const full = await rowsOf(actor.id);

      expect(scoped).toHaveLength(4);
      expect(scoped).toEqual(full);
      expect(
        (full as Array<{ ruleVersion: number }>).every((r) => r.ruleVersion === ruleVersion),
      ).toBe(true);
      expect(await eventsSnapshot(actor.id)).toEqual(before);
    },
  );

  it('per-submission derive uses a constant number of queries (≤ 20), independent of N', async () => {
    const counts: number[] = [];
    for (const n of [40, 800]) {
      const actor = await makeUser();
      const its = await makeItems(5);
      await addEvents(
        actor.id,
        mixedHistory(
          its.map((i) => i.id),
          n,
        ),
      );
      const svc = service(2);
      await svc.deriveForActor(actor.publicId, NOW, { learningItemPublicIds: [its[0].publicId] });
      queries = 0;
      await svc.deriveForActor(actor.publicId, NOW, { learningItemPublicIds: [its[0].publicId] });
      counts.push(queries);
    }
    expect(counts[0]).toBe(counts[1]);
    expect(counts[0]).toBeLessThanOrEqual(20);
  });

  it('rule switch and rollback: replay v2 then v1 reproduces the original v1 rows', async () => {
    const actor = await makeUser();
    const its = await makeItems(3);
    await addEvents(
      actor.id,
      mixedHistory(
        its.map((i) => i.id),
        45,
      ),
    );
    const events = await eventsSnapshot(actor.id);

    await service(1).deriveForActor(actor.publicId, NOW);
    const v1Rows = await rowsOf(actor.id);

    await service(2).replay(actor.publicId, NOW);
    const v2Rows = (await rowsOf(actor.id)) as Array<{ ruleVersion: number }>;
    expect(v2Rows.every((r) => r.ruleVersion === 2)).toBe(true);

    await service(1).replay(actor.publicId, NOW);
    expect(await rowsOf(actor.id)).toEqual(v1Rows);
    expect(await eventsSnapshot(actor.id)).toEqual(events);
  });

  it('the M5 (actor, item, occurred_at, id) index exists', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes
      WHERE tablename = 'learning_events'
        AND indexname = 'learning_events_actor_id_learning_item_id_occurred_at_id_idx'`;
    expect(rows).toHaveLength(1);
    expect(rows[0].indexdef).toContain('(actor_id, learning_item_id, occurred_at, id)');
  });
});
