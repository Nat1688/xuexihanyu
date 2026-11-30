/**
 * Mastery shadow evaluation (M5) — rule v1 vs rule v2, IN MEMORY ONLY.
 *
 * Pure: takes an ordered evidence list, folds every (actor, item) pair under
 * both rule versions with the production reducers, and reports the differences.
 * It never writes projections and never touches events; the operator script
 * (`scripts/mastery-shadow.cjs`) reads evidence inside a READ ONLY transaction.
 *
 * Acceptance (approved spec §8): pure-LEGACY pairs must show ZERO differences
 * (invariant I1); every difference elsewhere is reported for PO review.
 */
import { orderEvents, type StoredLearningEvent } from '../../learning-events/domain';
import {
  classifyEvidence,
  deriveProjectionForRule,
  groupKeyedEvents,
  MASTERY_STATE_RANK,
  type MasteryEvidenceEvent,
  type MasteryState,
  type RuleV2EvidenceEvent,
} from '../domain';

const STATES: readonly MasteryState[] = ['NEW', 'LEARNING', 'FAMILIAR', 'MASTERED'];

export interface ShadowReport {
  readonly pairs: number;
  readonly actors: number;
  readonly legacyOnlyPairs: number;
  /** matrix[v1State][v2State] = number of pairs. */
  readonly transitionMatrix: Readonly<Record<MasteryState, Readonly<Record<MasteryState, number>>>>;
  readonly changedPairs: number;
  readonly changedActors: number;
  /** v1 MASTERED, v2 lower, and the pair has no RECALL/LEGACY correct evidence. */
  readonly suspectedFalsePromotions: number;
  /** v1 MASTERED, v2 lower (any reason). */
  readonly v1MasteredV2Lower: number;
  /** Pure-LEGACY pairs whose v2 projection differs from v1 in ANY field — must be 0 (I1). */
  readonly legacyDifferences: number;
  /** Histogram of (v2.dueAt − v1.dueAt) in whole days, for changed pairs. */
  readonly dueAtDeltaDays: Readonly<Record<string, number>>;
}

function emptyMatrix(): Record<MasteryState, Record<MasteryState, number>> {
  const m = {} as Record<MasteryState, Record<MasteryState, number>>;
  for (const a of STATES) {
    m[a] = { NEW: 0, LEARNING: 0, FAMILIAR: 0, MASTERED: 0 };
  }
  return m;
}

export function evaluateShadow(
  events: readonly StoredLearningEvent[],
  recomputedAt: Date,
): ShadowReport {
  const ordered = orderEvents([...events]) as unknown as MasteryEvidenceEvent[];
  const groups = groupKeyedEvents(ordered);
  const matrix = emptyMatrix();
  const actors = new Set<string>();
  const changedActors = new Set<string>();
  const histogram: Record<string, number> = {};
  let changedPairs = 0;
  let suspectedFalsePromotions = 0;
  let v1MasteredV2Lower = 0;
  let legacyOnlyPairs = 0;
  let legacyDifferences = 0;

  for (const group of groups.values()) {
    actors.add(group.actorPublicId);
    const args = [
      group.actorPublicId,
      group.learningItemPublicId,
      group.events,
      recomputedAt,
    ] as const;
    const v1 = deriveProjectionForRule(1, ...args);
    const v2 = deriveProjectionForRule(2, ...args);
    matrix[v1.state][v2.state] += 1;

    const answers = (group.events as RuleV2EvidenceEvent[]).filter(
      (e) => e.type === 'ANSWER_SUBMITTED',
    );
    const legacyOnly = answers.every((e) => classifyEvidence(e) === 'LEGACY');
    const differs =
      v1.state !== v2.state ||
      v1.consecutiveCorrect !== v2.consecutiveCorrect ||
      v1.latestOutcomeLapsed !== v2.latestOutcomeLapsed ||
      v1.dueAt.getTime() !== v2.dueAt.getTime();

    if (legacyOnly) {
      legacyOnlyPairs += 1;
      if (differs) legacyDifferences += 1;
    }
    if (differs) {
      changedPairs += 1;
      changedActors.add(group.actorPublicId);
      const delta = Math.round((v2.dueAt.getTime() - v1.dueAt.getTime()) / 86_400_000);
      histogram[String(delta)] = (histogram[String(delta)] ?? 0) + 1;
    }
    if (v1.state === 'MASTERED' && MASTERY_STATE_RANK[v2.state] < MASTERY_STATE_RANK.MASTERED) {
      v1MasteredV2Lower += 1;
      const hasRecall = answers.some(
        (e) => e.metadata.outcome === 'correct' && classifyEvidence(e) !== 'RECOGNITION',
      );
      if (!hasRecall) suspectedFalsePromotions += 1;
    }
  }

  return {
    pairs: groups.size,
    actors: actors.size,
    legacyOnlyPairs,
    transitionMatrix: matrix,
    changedPairs,
    changedActors: changedActors.size,
    suspectedFalsePromotions,
    v1MasteredV2Lower,
    legacyDifferences,
    dueAtDeltaDays: histogram,
  };
}
