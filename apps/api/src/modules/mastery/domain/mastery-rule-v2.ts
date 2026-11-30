/**
 * Mastery rule version 2 (M5) — deterministic, anti-inflation reducer.
 *
 * Approved specification: research `review-v2/mastery-v2-evidence/01-rule-specification.md`
 * with the PO-approved parameters (familiar 2, mastered 4, min recall credits 2,
 * min distinct days 2, assessment spacing 20 h, demotion DISABLED, day boundary
 * Asia/Ho_Chi_Minh fixed +07:00). The parameters are CONSTANTS of the rule
 * version (never a user option), so a rebuild always reproduces the result.
 *
 * Differences from v1 (all pure functions of the ordered evidence of ONE
 * (actor, item) pair; no other table is read, no clock, no randomness):
 *
 *   - Evidence class: schemaVersion 1 → LEGACY (graded exactly like v1);
 *     v2 TYPING → RECALL; v2 MULTIPLE_CHOICE / TRUE_FALSE / other → RECOGNITION.
 *   - Credit unit: all v2 answers that share a `studySessionRef` form ONE unit
 *     that can earn at most one correct credit (a later correct answer in the
 *     unit may only upgrade the credit's class). Every other event is its own unit.
 *     Every incorrect answer still resets the streak (a lapse).
 *   - FAMILIAR → MASTERED additionally needs ≥ 2 RECALL/LEGACY credits in the
 *     streak on ≥ 2 distinct days; the day condition is waived when the whole
 *     streak is LEGACY (invariant I1: pure-legacy history equals v1 exactly).
 *   - An ASSESSMENT credit within 20 h of the previous ASSESSMENT credit still
 *     extends the streak but contributes no day.
 *   - Demotion (MASTERED → FAMILIAR) is implemented but DISABLED by the approved
 *     parameters; a single incorrect Test answer never demotes.
 *
 * The review schedule table and the lapse step-down are unchanged from v1.
 */
import {
  buildDerivedProjection,
  type MasteryEvidenceEvent,
  type MasteryProjection,
} from './mastery-projection';
import { type MasteryState } from './mastery-state';

const MS_HOUR = 3_600_000;
const MS_DAY = 24 * MS_HOUR;

/** Rule-v2 parameters. Production ALWAYS uses {@link RULE_V2_PARAMETERS}. */
export interface RuleV2Parameters {
  readonly familiarThreshold: number;
  readonly masteredThreshold: number;
  readonly minRecallCredits: number;
  readonly minDistinctDays: number;
  readonly assessmentSpacingMs: number;
  readonly demotionEnabled: boolean;
  readonly demotionMinGapMs: number;
  /** Fixed offset of the learning-day boundary from UTC, in minutes. */
  readonly dayOffsetMinutes: number;
}

/** PO-approved constants of rule version 2. */
export const RULE_V2_PARAMETERS: RuleV2Parameters = Object.freeze({
  familiarThreshold: 2,
  masteredThreshold: 4,
  minRecallCredits: 2,
  minDistinctDays: 2,
  assessmentSpacingMs: 20 * MS_HOUR,
  demotionEnabled: false,
  demotionMinGapMs: 20 * MS_HOUR,
  dayOffsetMinutes: 7 * 60, // Asia/Ho_Chi_Minh, fixed +07:00 (no DST)
});

export type EvidenceClass = 'LEGACY' | 'RECALL' | 'RECOGNITION';

const CLASS_RANK: Readonly<Record<EvidenceClass, number>> = Object.freeze({
  RECOGNITION: 1,
  RECALL: 2,
  LEGACY: 2,
});

/** Rule-v2 view of an evidence event (a superset of the v1 view). */
export interface RuleV2EvidenceEvent extends MasteryEvidenceEvent {
  readonly schemaVersion?: number;
  readonly metadata: MasteryEvidenceEvent['metadata'] & {
    readonly format?: string | number | boolean;
    readonly context?: string | number | boolean;
    readonly studySessionRef?: string | number | boolean;
  };
}

/** Classify one answer's evidence strength. Missing schemaVersion = legacy. */
export function classifyEvidence(event: RuleV2EvidenceEvent): EvidenceClass {
  if ((event.schemaVersion ?? 1) === 1) return 'LEGACY';
  return event.metadata.format === 'TYPING' ? 'RECALL' : 'RECOGNITION';
}

function creditUnit(event: RuleV2EvidenceEvent): string {
  const ref = event.metadata.studySessionRef;
  return event.schemaVersion === 2 && typeof ref === 'string' && ref.length > 0
    ? `S:${ref}`
    : `E:${event.publicId}`;
}

/** Learning-day number of an instant under a fixed UTC offset. */
export function learningDay(at: Date, offsetMinutes: number): number {
  return Math.floor((at.getTime() + offsetMinutes * 60_000) / MS_DAY);
}

interface Credit {
  readonly unit: string;
  cls: EvidenceClass;
  day: number | null;
}

function masteryReady(streak: readonly Credit[], p: RuleV2Parameters): boolean {
  const recallish = streak.filter((c) => c.cls === 'RECALL' || c.cls === 'LEGACY');
  if (recallish.length < p.minRecallCredits) return false;
  if (streak.every((c) => c.cls === 'LEGACY')) return true; // I1
  const days = new Set(recallish.filter((c) => c.day !== null).map((c) => c.day));
  return days.size >= p.minDistinctDays;
}

/** Result of folding one pair's evidence under rule v2 (exposed for audit/shadow). */
export interface RuleV2Fold {
  readonly state: MasteryState;
  readonly streak: number;
  readonly latestOutcomeLapsed: boolean;
  readonly lastEventAt: Date | null;
  readonly lastEventPublicId: string | null;
}

/**
 * Fold ONE pair's events (already in `(occurredAt, publicId)` order) under rule
 * v2. Events for another item must be filtered out by the caller.
 */
export function foldRuleV2(
  orderedEvents: readonly RuleV2EvidenceEvent[],
  params: RuleV2Parameters = RULE_V2_PARAMETERS,
): RuleV2Fold {
  let state: MasteryState = 'NEW';
  let streak: Credit[] = [];
  const credited = new Set<string>();
  let lapsed = false;
  let recallLapses: Array<{ unit: string; at: number }> = [];
  let lastAssessmentCreditAt: number | null = null;
  let lastEventAt: Date | null = null;
  let lastEventPublicId: string | null = null;

  for (const event of orderedEvents) {
    const at = event.occurredAt.getTime();
    lastEventAt = event.occurredAt;
    lastEventPublicId = event.publicId;

    if (event.type !== 'ANSWER_SUBMITTED') {
      if (event.type === 'EXERCISE_COMPLETED' && state === 'NEW') state = 'LEARNING';
      continue;
    }
    const cls = classifyEvidence(event);
    const unit = creditUnit(event);
    const outcome = event.metadata.outcome;

    if (outcome === 'correct') {
      lapsed = false;
      recallLapses = [];
      if (credited.has(unit)) {
        const existing = streak.find((c) => c.unit === unit);
        if (existing && CLASS_RANK[cls] > CLASS_RANK[existing.cls]) {
          existing.cls = cls;
          existing.day = learningDay(event.occurredAt, params.dayOffsetMinutes);
        }
        continue;
      }
      credited.add(unit);
      let day: number | null = learningDay(event.occurredAt, params.dayOffsetMinutes);
      if (event.metadata.context === 'ASSESSMENT') {
        if (
          lastAssessmentCreditAt !== null &&
          at - lastAssessmentCreditAt < params.assessmentSpacingMs
        ) {
          day = null;
        }
        lastAssessmentCreditAt = at;
      }
      streak.push({ unit, cls, day });
      if (state === 'NEW') state = 'LEARNING';
      else if (state === 'LEARNING' && streak.length >= params.familiarThreshold)
        state = 'FAMILIAR';
      else if (
        state === 'FAMILIAR' &&
        streak.length >= params.masteredThreshold &&
        masteryReady(streak, params)
      ) {
        state = 'MASTERED';
      }
    } else if (outcome === 'incorrect') {
      streak = [];
      lapsed = true;
      if (
        params.demotionEnabled &&
        (cls === 'RECALL' || cls === 'LEGACY') &&
        !recallLapses.some((l) => l.unit === unit)
      ) {
        recallLapses.push({ unit, at });
        const first = recallLapses[0];
        const last = recallLapses[recallLapses.length - 1];
        if (
          state === 'MASTERED' &&
          recallLapses.length >= 2 &&
          last.at - first.at >= params.demotionMinGapMs
        ) {
          state = 'FAMILIAR';
          recallLapses = [];
        }
      }
    }
  }

  return {
    state,
    streak: streak.length,
    latestOutcomeLapsed: lapsed,
    lastEventAt,
    lastEventPublicId,
  };
}

/**
 * Derive a rule-v2 projection for one (actor, item) pair. Same contract as the
 * v1 `deriveProjection`: ordered input, events for other items ignored, pure,
 * `recomputedAt` stamped by the caller.
 */
export function deriveProjectionV2(
  actorPublicId: string,
  learningItemPublicId: string,
  orderedEvents: readonly RuleV2EvidenceEvent[],
  recomputedAt: Date,
  params: RuleV2Parameters = RULE_V2_PARAMETERS,
): MasteryProjection {
  const own = orderedEvents.filter((e) => e.refs.learningItemPublicId === learningItemPublicId);
  const fold = foldRuleV2(own, params);
  return buildDerivedProjection({
    actorPublicId,
    learningItemPublicId,
    state: fold.state,
    consecutiveCorrect: fold.streak,
    latestOutcomeLapsed: fold.latestOutcomeLapsed,
    lastEventAt: fold.lastEventAt,
    lastEventPublicId: fold.lastEventPublicId,
    recomputedAt,
    ruleVersion: 2,
  });
}
