/**
 * Prisma-backed mastery event reader (CP-04).
 *
 * A STRICTLY READ-ONLY adapter over the CP-03 `learning_events` table. It
 * exposes `listByActor` (bounded evidence read, deterministic order) and
 * `listAll` (full ordered read for a rebuild). There is NO append/update/delete
 * method — the mastery boundary cannot mutate evidence.
 *
 * It maps rows to persistence-agnostic {@link StoredLearningEvent} views whose
 * only surfaced identifier is `publicId`; the internal surrogate `id` never
 * leaves this layer. Reads are ordered `(occurredAt, id)` — the same total order
 * the CP-03 contract uses — so replay/rebuild is reproducible.
 */
import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '../../foundation/prisma.service';
import {
  type EventMetadata,
  type LearningEventRefs,
  type LearningEventType,
  type StoredLearningEvent,
} from '../../learning-events/domain';
import { type MasteryEventReader } from '../application/mastery-event-reader';
import { type MasteryPrismaClient } from './prisma-mastery-client';

interface EventRow {
  publicId: string;
  type: LearningEventType;
  schemaVersion: number;
  actorId: string;
  courseId: string | null;
  unitId: string | null;
  lessonId: string | null;
  learningItemId: string | null;
  exerciseRef: string | null;
  occurredAt: Date;
  metadata: unknown;
  createdAt: Date;
}

interface ResolvedRow extends EventRow {
  actorPublicId: string;
  coursePublicId: string | null;
  unitPublicId: string | null;
  lessonPublicId: string | null;
  learningItemPublicId: string | null;
}

const EVENT_SELECT = {
  publicId: true,
  type: true,
  schemaVersion: true,
  actorId: true,
  courseId: true,
  unitId: true,
  lessonId: true,
  learningItemId: true,
  exerciseRef: true,
  occurredAt: true,
  metadata: true,
  createdAt: true,
} as const;

function asMetadata(value: unknown): EventMetadata {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as EventMetadata;
  }
  return Object.freeze({});
}

function toStored(row: ResolvedRow): StoredLearningEvent {
  const refs: LearningEventRefs = Object.freeze({
    coursePublicId: row.coursePublicId,
    unitPublicId: row.unitPublicId,
    lessonPublicId: row.lessonPublicId,
    learningItemPublicId: row.learningItemPublicId,
    exerciseRef: row.exerciseRef,
  });
  return {
    publicId: row.publicId,
    type: row.type,
    schemaVersion: row.schemaVersion,
    actorPublicId: row.actorPublicId,
    refs,
    occurredAt: row.occurredAt,
    metadata: asMetadata(row.metadata),
    createdAt: row.createdAt,
  };
}

@Injectable()
export class PrismaMasteryEventReader implements MasteryEventReader {
  constructor(@Inject(PrismaService) private readonly prisma: MasteryPrismaClient) {}

  /**
   * O1 (M5): resolve every surrogate reference of a batch of rows with ONE
   * `findMany` per reference kind (unique ids only) instead of up to five
   * `findUnique` per row. Pure mapping change: same values, same order.
   */
  private async resolveRows(
    rows: readonly EventRow[],
    knownActor?: { id: string; publicId: string },
  ): Promise<StoredLearningEvent[]> {
    if (rows.length === 0) return [];
    const unique = (pick: (row: EventRow) => string | null): string[] => [
      ...new Set(rows.map(pick).filter((v): v is string => typeof v === 'string')),
    ];
    const toMap = (found: Array<{ id: string; publicId: string }>): Map<string, string> =>
      new Map(found.map((r) => [r.id, r.publicId]));
    const select = { id: true, publicId: true } as const;

    const actorIds = unique((r) => r.actorId).filter((id) => id !== knownActor?.id);
    const courseIds = unique((r) => r.courseId);
    const unitIds = unique((r) => r.unitId);
    const lessonIds = unique((r) => r.lessonId);
    const itemIds = unique((r) => r.learningItemId);

    const [actors, courses, units, lessons, items] = await Promise.all([
      actorIds.length ? this.prisma.user.findMany({ where: { id: { in: actorIds } }, select }) : [],
      courseIds.length
        ? this.prisma.course.findMany({ where: { id: { in: courseIds } }, select })
        : [],
      unitIds.length ? this.prisma.unit.findMany({ where: { id: { in: unitIds } }, select }) : [],
      lessonIds.length
        ? this.prisma.lesson.findMany({ where: { id: { in: lessonIds } }, select })
        : [],
      itemIds.length
        ? this.prisma.learningItem.findMany({ where: { id: { in: itemIds } }, select })
        : [],
    ]);
    const actorMap = toMap(actors);
    if (knownActor) actorMap.set(knownActor.id, knownActor.publicId);
    const courseMap = toMap(courses);
    const unitMap = toMap(units);
    const lessonMap = toMap(lessons);
    const itemMap = toMap(items);
    const ref = (map: Map<string, string>, id: string | null): string | null =>
      id ? (map.get(id) ?? null) : null;

    return rows.map((row) =>
      toStored({
        ...row,
        actorPublicId: actorMap.get(row.actorId) ?? '',
        coursePublicId: ref(courseMap, row.courseId),
        unitPublicId: ref(unitMap, row.unitId),
        lessonPublicId: ref(lessonMap, row.lessonId),
        learningItemPublicId: ref(itemMap, row.learningItemId),
      }),
    );
  }

  async listByActor(actorPublicId: string): Promise<StoredLearningEvent[]> {
    const actor = await this.prisma.user.findUnique({
      where: { publicId: actorPublicId },
      select: { id: true, publicId: true },
    });
    if (!actor) return [];

    const rows = await this.prisma.learningEvent.findMany({
      where: { actorId: actor.id },
      select: EVENT_SELECT,
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    return this.resolveRows(rows, actor);
  }

  /**
   * O2 (M5): the complete ordered history of the given items for one actor,
   * served by the `(actor_id, learning_item_id, occurred_at, id)` index.
   */
  async listByActorItems(
    actorPublicId: string,
    learningItemPublicIds: readonly string[],
  ): Promise<StoredLearningEvent[]> {
    const wanted = [...new Set(learningItemPublicIds)];
    if (wanted.length === 0) return [];
    const [actor, items] = await Promise.all([
      this.prisma.user.findUnique({
        where: { publicId: actorPublicId },
        select: { id: true, publicId: true },
      }),
      this.prisma.learningItem.findMany({
        where: { publicId: { in: wanted } },
        select: { id: true },
      }),
    ]);
    if (!actor || items.length === 0) return [];

    const rows = await this.prisma.learningEvent.findMany({
      where: { actorId: actor.id, learningItemId: { in: items.map((i) => i.id) } },
      select: EVENT_SELECT,
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    return this.resolveRows(rows, actor);
  }

  async listAll(): Promise<StoredLearningEvent[]> {
    const rows = await this.prisma.learningEvent.findMany({
      select: EVENT_SELECT,
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    return this.resolveRows(rows);
  }
}
