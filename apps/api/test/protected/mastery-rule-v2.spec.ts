/**
 * M5 — mastery rule v2 against the approved test vectors (V1–V15).
 *
 * `test/fixtures/mastery-v2-vectors.json` is the research vector set verbatim
 * (review-v2/mastery-v2-evidence/test-vectors.json). Each vector is asserted:
 *   - under the research harness parameters (UTC day, demotion per vector), to
 *     prove the production reducer equals the verified reference; and
 *   - under the PO-approved production constants (+07:00 day, demotion OFF).
 * The v1 column is the real CP-04 reducer.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  classifyEvidence,
  deriveProjection,
  deriveProjectionForRule,
  deriveProjectionV2,
  learningDay,
  MasteryRuleVersionError,
  RULE_V2_PARAMETERS,
  SUPPORTED_RULE_VERSIONS,
  CURRENT_RULE_VERSION,
  validateRuleVersion,
  type RuleV2EvidenceEvent,
  type RuleV2Parameters,
} from '../../src/modules/mastery/domain';
import { evaluateShadow } from '../../src/modules/mastery/application/mastery-shadow';
import { type StoredLearningEvent } from '../../src/modules/learning-events/domain';

interface VectorEvent {
  id: string;
  at: string;
  type?: string;
  schemaVersion: number;
  outcome: string;
  format?: string;
  mode?: string;
  context?: string;
  studySessionRef?: string;
}
interface Vector {
  id: string;
  title: string;
  base?: string;
  sameAs?: string;
  arrivalOrder?: string[];
  config?: Partial<RuleV2Parameters>;
  events?: VectorEvent[];
  expect: { v1: string; v2: string; v2_vn?: string; lapsed?: boolean; dueAt?: string };
}

const FIXTURE = JSON.parse(
  readFileSync(join(__dirname, '..', 'fixtures', 'mastery-v2-vectors.json'), 'utf8'),
) as { vectors: Vector[] };
const BY_ID = new Map(FIXTURE.vectors.map((v) => [v.id, v]));

const ACTOR = '00000000-0000-4000-8000-0000000000a1';
const ITEM = '00000000-0000-4000-8000-0000000000b1';
const NOW = new Date('2026-11-28T00:00:00.000Z');

/** Research harness parameters: UTC day boundary, demotion off unless the vector enables it. */
const RESEARCH: RuleV2Parameters = { ...RULE_V2_PARAMETERS, dayOffsetMinutes: 0 };

function eventsOf(v: Vector): VectorEvent[] {
  if (v.sameAs) {
    const base = eventsOf(BY_ID.get(v.sameAs)!);
    const pos = new Map(v.arrivalOrder!.map((id, i) => [id, i]));
    return [...base].sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  }
  return [...(v.base ? eventsOf(BY_ID.get(v.base)!) : []), ...(v.events ?? [])];
}

function toEvidence(e: VectorEvent): RuleV2EvidenceEvent & { actorPublicId: string } {
  const metadata: Record<string, string> = { outcome: e.outcome };
  if (e.schemaVersion === 2) {
    if (e.format) metadata.format = e.format;
    if (e.mode) metadata.mode = e.mode;
    if (e.context) metadata.context = e.context;
    if (e.studySessionRef) metadata.studySessionRef = e.studySessionRef;
  }
  return {
    publicId: e.id,
    type: e.type ?? 'ANSWER_SUBMITTED',
    schemaVersion: e.schemaVersion,
    occurredAt: new Date(e.at),
    refs: { learningItemPublicId: ITEM },
    metadata,
    actorPublicId: ACTOR,
  };
}

/** Fold order is (occurredAt, publicId) — the production ordering contract. */
function ordered(v: Vector): RuleV2EvidenceEvent[] {
  return eventsOf(v)
    .map(toEvidence)
    .sort(
      (a, b) =>
        a.occurredAt.getTime() - b.occurredAt.getTime() ||
        (a.publicId < b.publicId ? -1 : a.publicId > b.publicId ? 1 : 0),
    );
}

describe('mastery rule v2 — approved vectors (M5)', () => {
  it('loads the 15 approved vectors', () => {
    expect(FIXTURE.vectors.map((v) => v.id)).toEqual(
      Array.from({ length: 15 }, (_, i) => `V${i + 1}`),
    );
  });

  describe.each(FIXTURE.vectors.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const events = ordered(v);

    it('v1 column is the real CP-04 reducer', () => {
      const p1 = deriveProjection(ACTOR, ITEM, events, NOW);
      expect(p1.state).toBe(v.expect.v1);
      if (v.expect.lapsed !== undefined) expect(p1.latestOutcomeLapsed).toBe(v.expect.lapsed);
      if (v.expect.dueAt) expect(p1.dueAt.toISOString()).toBe(v.expect.dueAt);
    });

    it('v2 equals the verified research reference (UTC day)', () => {
      const p2 = deriveProjectionV2(ACTOR, ITEM, events, NOW, { ...RESEARCH, ...v.config });
      expect(p2.state).toBe(v.expect.v2);
      expect(p2.ruleVersion).toBe(2);
      if (v.expect.lapsed !== undefined) expect(p2.latestOutcomeLapsed).toBe(v.expect.lapsed);
      if (v.expect.dueAt) expect(p2.dueAt.toISOString()).toBe(v.expect.dueAt);
    });

    it('v2 under the approved production constants (+07:00, demotion off)', () => {
      const p2 = deriveProjectionForRule(2, ACTOR, ITEM, events, NOW);
      // Demotion is disabled in production, so V9 (demotion-on scenario) keeps MASTERED.
      const expected = v.expect.v2_vn ?? (v.id === 'V9' ? 'MASTERED' : v.expect.v2);
      expect(p2.state).toBe(expected);
    });
  });
});

describe('mastery rule v2 — invariants and policy (M5)', () => {
  it('approved constants are frozen', () => {
    expect(RULE_V2_PARAMETERS).toEqual({
      familiarThreshold: 2,
      masteredThreshold: 4,
      minRecallCredits: 2,
      minDistinctDays: 2,
      assessmentSpacingMs: 20 * 3_600_000,
      demotionEnabled: false,
      demotionMinGapMs: 20 * 3_600_000,
      dayOffsetMinutes: 420,
    });
    expect(Object.isFrozen(RULE_V2_PARAMETERS)).toBe(true);
  });

  it('day boundary is 17:00Z (= 00:00 Asia/Ho_Chi_Minh)', () => {
    const before = new Date('2026-01-05T16:59:59.999Z');
    const after = new Date('2026-01-05T17:00:00.000Z');
    expect(learningDay(after, 420) - learningDay(before, 420)).toBe(1);
    expect(learningDay(after, 0)).toBe(learningDay(before, 0));
  });

  it('classification: schemaVersion 1 → LEGACY, TYPING → RECALL, others → RECOGNITION', () => {
    const base = { publicId: 'x', type: 'ANSWER_SUBMITTED', occurredAt: NOW, refs: {} };
    expect(classifyEvidence({ ...base, schemaVersion: 1, metadata: { format: 'TYPING' } })).toBe(
      'LEGACY',
    );
    expect(classifyEvidence({ ...base, metadata: {} })).toBe('LEGACY');
    expect(classifyEvidence({ ...base, schemaVersion: 2, metadata: { format: 'TYPING' } })).toBe(
      'RECALL',
    );
    expect(
      classifyEvidence({ ...base, schemaVersion: 2, metadata: { format: 'MULTIPLE_CHOICE' } }),
    ).toBe('RECOGNITION');
  });

  it('I1: random pure-legacy histories are byte-identical to v1 (except ruleVersion)', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let trial = 0; trial < 200; trial++) {
      const n = 1 + Math.floor(rnd() * 14);
      const events: RuleV2EvidenceEvent[] = [];
      let t = Date.UTC(2026, 0, 1);
      for (let i = 0; i < n; i++) {
        t += Math.floor(rnd() * 3 * 86_400_000);
        const kind = rnd();
        events.push({
          publicId: `e${String(i).padStart(3, '0')}`,
          type:
            kind < 0.1 ? 'EXERCISE_COMPLETED' : kind < 0.15 ? 'LESSON_STARTED' : 'ANSWER_SUBMITTED',
          schemaVersion: 1,
          occurredAt: new Date(t),
          refs: { learningItemPublicId: ITEM },
          metadata: { outcome: rnd() < 0.7 ? 'correct' : 'incorrect' },
        });
      }
      const p1 = deriveProjection(ACTOR, ITEM, events, NOW);
      const p2 = deriveProjectionV2(ACTOR, ITEM, events, NOW);
      expect({ ...p2, ruleVersion: 1 }).toEqual(p1);
    }
  });

  it('a session credit counts once; any wrong answer inside it still lapses', () => {
    const mk = (id: string, at: string, outcome: string, format = 'TYPING') => ({
      publicId: id,
      type: 'ANSWER_SUBMITTED',
      schemaVersion: 2,
      occurredAt: new Date(at),
      refs: { learningItemPublicId: ITEM },
      metadata: { outcome, format, context: 'PRACTICE', studySessionRef: 'S1' },
    });
    const p = deriveProjectionV2(
      ACTOR,
      ITEM,
      [
        mk('a', '2026-01-05T01:00:00Z', 'correct'),
        mk('b', '2026-01-05T01:01:00Z', 'correct'),
        mk('c', '2026-01-05T01:02:00Z', 'incorrect'),
      ],
      NOW,
    );
    expect(p.state).toBe('LEARNING');
    expect(p.consecutiveCorrect).toBe(0);
    expect(p.latestOutcomeLapsed).toBe(true);
  });

  it('rule version policy: [1,2] supported, default stays 1, v1 reducer refuses v2', () => {
    expect(SUPPORTED_RULE_VERSIONS).toEqual([1, 2]);
    expect(CURRENT_RULE_VERSION).toBe(1);
    expect(validateRuleVersion(2)).toBe(2);
    expect(() => validateRuleVersion(3)).toThrow(MasteryRuleVersionError);
    expect(() => deriveProjection(ACTOR, ITEM, [], NOW, 2)).toThrow(MasteryRuleVersionError);
  });
});

describe('mastery shadow evaluation (M5)', () => {
  function stored(e: RuleV2EvidenceEvent, actor: string, item: string): StoredLearningEvent {
    return {
      publicId: e.publicId,
      type: e.type as StoredLearningEvent['type'],
      schemaVersion: e.schemaVersion ?? 1,
      actorPublicId: actor,
      refs: {
        coursePublicId: null,
        unitPublicId: null,
        lessonPublicId: null,
        learningItemPublicId: item,
        exerciseRef: null,
      },
      occurredAt: e.occurredAt,
      metadata: e.metadata as StoredLearningEvent['metadata'],
      createdAt: e.occurredAt,
    };
  }

  it('reports V3-style MCQ inflation and zero legacy differences', () => {
    const legacy = ordered(BY_ID.get('V2')!).map((e) => stored(e, 'actor-1', 'item-legacy'));
    const mcq = ordered(BY_ID.get('V3')!).map((e) => stored(e, 'actor-2', 'item-mcq'));
    const report = evaluateShadow([...mcq, ...legacy], NOW);
    expect(report.pairs).toBe(2);
    expect(report.actors).toBe(2);
    expect(report.legacyOnlyPairs).toBe(1);
    expect(report.legacyDifferences).toBe(0);
    expect(report.transitionMatrix.MASTERED.MASTERED).toBe(1);
    expect(report.transitionMatrix.MASTERED.FAMILIAR).toBe(1);
    expect(report.changedPairs).toBe(1);
    expect(report.changedActors).toBe(1);
    expect(report.v1MasteredV2Lower).toBe(1);
    expect(report.suspectedFalsePromotions).toBe(1);
    expect(report.dueAtDeltaDays).toEqual({ '-6': 1 });
  });
});
