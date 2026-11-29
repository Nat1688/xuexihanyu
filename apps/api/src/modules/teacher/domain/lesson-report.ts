/**
 * M8 — class × item lesson report (pure aggregation).
 *
 * Inputs are already scoped to ONE class roster and ONE lesson by the caller.
 * The report keeps the approved distinction between:
 *   - mastery: derived projections, the authoritative "how well does the
 *     student know this item";
 *   - Learn completion: per assignment;
 *   - Test score: derived from the stored submissions of finalized Tests;
 *   - answer accuracy: raw evidence counts, all contexts, with assessment shown
 *     separately.
 *
 * Weak item rule (deterministic, documented for teachers):
 *   at least WEAK_MIN_ATTEMPTS graded answers in the class AND class accuracy
 *   below WEAK_ACCURACY; OR at least half of the students who studied the item
 *   answered it wrong at least once and are still NEW/LEARNING. A student with
 *   only correct answers is never "struggling": under mastery rule v2 one perfect
 *   Learn session is a single credit, so NEW/LEARNING alone means "too early to
 *   tell", not "weak".
 */
export const WEAK_MIN_ATTEMPTS = 3;
export const WEAK_ACCURACY = 0.7;

export type ReportMasteryState = 'NEW' | 'LEARNING' | 'FAMILIAR' | 'MASTERED';
const STATES: readonly ReportMasteryState[] = ['NEW', 'LEARNING', 'FAMILIAR', 'MASTERED'];

export interface ReportItemInput {
  readonly itemPublicId: string;
  readonly simplified: string | null;
  readonly pinyin: string | null;
  readonly meaning: string | null;
}

export interface ReportStudentInput {
  readonly studentPublicId: string;
  readonly login: string;
}

export interface ReportEvidenceRow {
  readonly studentPublicId: string;
  readonly itemPublicId: string;
  readonly correct: number;
  readonly incorrect: number;
  readonly assessmentCorrect: number;
  readonly assessmentIncorrect: number;
}

export interface ReportMasteryRow {
  readonly studentPublicId: string;
  readonly itemPublicId: string;
  readonly state: ReportMasteryState;
}

export interface ReportActivityRow {
  readonly studentPublicId: string;
  readonly activity: 'LESSON' | 'LEARN' | 'TEST';
  readonly completed: boolean;
  /** TEST: time ran out before the student submitted (not graded yet). */
  readonly expired?: boolean;
}

export interface ReportTestRow {
  readonly studentPublicId: string;
  readonly correct: number;
  readonly total: number;
  readonly finalizedAt: Date;
}

export type MasteryCounts = Record<ReportMasteryState, number>;

export interface LessonReport {
  readonly students: ReadonlyArray<{
    readonly studentId: string;
    readonly login: string;
    readonly mastery: MasteryCounts & { readonly items: number };
    readonly attempts: number;
    readonly accuracy: number | null;
    readonly learn: { readonly assigned: number; readonly completed: number };
    readonly test: {
      readonly assigned: number;
      readonly completed: number;
      readonly expired: number;
      readonly latest: {
        readonly correct: number;
        readonly total: number;
        readonly percent: number | null;
        readonly finalizedAt: Date;
      } | null;
      readonly best: number | null;
    };
  }>;
  readonly items: ReadonlyArray<{
    readonly itemId: string;
    readonly simplified: string | null;
    readonly pinyin: string | null;
    readonly meaning: string | null;
    readonly attempts: number;
    readonly correct: number;
    readonly accuracy: number | null;
    readonly assessmentAttempts: number;
    readonly assessmentAccuracy: number | null;
    readonly studentsWithEvidence: number;
    readonly mastery: MasteryCounts;
    readonly weak: boolean;
  }>;
  readonly matrix: ReadonlyArray<{
    readonly studentId: string;
    readonly itemId: string;
    readonly state: ReportMasteryState;
  }>;
}

const ratio = (num: number, den: number): number | null =>
  den > 0 ? Math.round((num / den) * 1000) / 1000 : null;
const percent = (num: number, den: number): number | null =>
  den > 0 ? Math.round((num / den) * 1000) / 10 : null;
const zero = (): MasteryCounts => ({ NEW: 0, LEARNING: 0, FAMILIAR: 0, MASTERED: 0 });

export function buildLessonReport(input: {
  readonly students: readonly ReportStudentInput[];
  readonly items: readonly ReportItemInput[];
  readonly evidence: readonly ReportEvidenceRow[];
  readonly mastery: readonly ReportMasteryRow[];
  readonly activities: readonly ReportActivityRow[];
  readonly tests: readonly ReportTestRow[];
}): LessonReport {
  const studentIds = new Set(input.students.map((s) => s.studentPublicId));
  const itemIds = new Set(input.items.map((i) => i.itemPublicId));
  const inScope = (s: string, i: string) => studentIds.has(s) && itemIds.has(i);
  const evidence = input.evidence.filter((e) => inScope(e.studentPublicId, e.itemPublicId));
  const mastery = input.mastery.filter(
    (m) => inScope(m.studentPublicId, m.itemPublicId) && STATES.includes(m.state),
  );

  const students = input.students.map((s) => {
    const own = evidence.filter((e) => e.studentPublicId === s.studentPublicId);
    const correct = own.reduce((n, e) => n + e.correct, 0);
    const attempts = own.reduce((n, e) => n + e.correct + e.incorrect, 0);
    const counts = zero();
    for (const m of mastery) if (m.studentPublicId === s.studentPublicId) counts[m.state] += 1;
    // Items without a projection are NEW for this student.
    counts.NEW = input.items.length - counts.LEARNING - counts.FAMILIAR - counts.MASTERED;
    const acts = input.activities.filter((a) => a.studentPublicId === s.studentPublicId);
    const tests = input.tests
      .filter((t) => t.studentPublicId === s.studentPublicId)
      .sort((a, b) => a.finalizedAt.getTime() - b.finalizedAt.getTime());
    const latest = tests[tests.length - 1];
    const best = tests.reduce<number | null>((m, t) => {
      const p = percent(t.correct, t.total);
      return p === null ? m : m === null ? p : Math.max(m, p);
    }, null);
    return {
      studentId: s.studentPublicId,
      login: s.login,
      mastery: { ...counts, items: input.items.length },
      attempts,
      accuracy: ratio(correct, attempts),
      learn: {
        assigned: acts.filter((a) => a.activity === 'LEARN').length,
        completed: acts.filter((a) => a.activity === 'LEARN' && a.completed).length,
      },
      test: {
        assigned: acts.filter((a) => a.activity === 'TEST').length,
        completed: acts.filter((a) => a.activity === 'TEST' && a.completed).length,
        expired: acts.filter((a) => a.activity === 'TEST' && a.expired).length,
        latest: latest
          ? {
              correct: latest.correct,
              total: latest.total,
              percent: percent(latest.correct, latest.total),
              finalizedAt: latest.finalizedAt,
            }
          : null,
        best,
      },
    };
  });

  const items = input.items.map((item) => {
    const rows = evidence.filter((e) => e.itemPublicId === item.itemPublicId);
    const correct = rows.reduce((n, e) => n + e.correct, 0);
    const attempts = rows.reduce((n, e) => n + e.correct + e.incorrect, 0);
    const aCorrect = rows.reduce((n, e) => n + e.assessmentCorrect, 0);
    const aAttempts = rows.reduce((n, e) => n + e.assessmentCorrect + e.assessmentIncorrect, 0);
    const studied = new Set(
      rows.filter((e) => e.correct + e.incorrect > 0).map((e) => e.studentPublicId),
    );
    const lapsed = new Set(rows.filter((e) => e.incorrect > 0).map((e) => e.studentPublicId));
    const counts = zero();
    for (const m of mastery) if (m.itemPublicId === item.itemPublicId) counts[m.state] += 1;
    counts.NEW = input.students.length - counts.LEARNING - counts.FAMILIAR - counts.MASTERED;
    const struggling = mastery.filter(
      (m) =>
        m.itemPublicId === item.itemPublicId &&
        lapsed.has(m.studentPublicId) &&
        (m.state === 'NEW' || m.state === 'LEARNING'),
    ).length;
    const accuracy = ratio(correct, attempts);
    const weak =
      attempts >= WEAK_MIN_ATTEMPTS &&
      ((accuracy !== null && accuracy < WEAK_ACCURACY) ||
        (studied.size > 0 && struggling * 2 >= studied.size));
    return {
      itemId: item.itemPublicId,
      simplified: item.simplified,
      pinyin: item.pinyin,
      meaning: item.meaning,
      attempts,
      correct,
      accuracy,
      assessmentAttempts: aAttempts,
      assessmentAccuracy: ratio(aCorrect, aAttempts),
      studentsWithEvidence: studied.size,
      mastery: counts,
      weak,
    };
  });

  return {
    students,
    items,
    matrix: mastery.map((m) => ({
      studentId: m.studentPublicId,
      itemId: m.itemPublicId,
      state: m.state,
    })),
  };
}
