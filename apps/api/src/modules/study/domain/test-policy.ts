/**
 * M7 — configurable Test, pure policy.
 *
 * Approved parameters:
 *   - formats: MULTIPLE_CHOICE and TYPING only;
 *   - all questions issued up front and frozen;
 *   - drafts persisted; answers hidden until the whole Test is submitted;
 *   - unanswered questions count as incorrect but produce NO evidence;
 *   - the score is DERIVED from the stored submissions (never a stored column).
 */
import { createHash } from 'node:crypto';

export const TEST_LIMITS = Object.freeze({
  maxQuestions: 50,
  defaultQuestions: 20,
  sessionTtlMs: 24 * 60 * 60 * 1000,
  draftMaxLength: 500,
});

export type TestFormat = 'MULTIPLE_CHOICE' | 'TYPING';
export type TestTypingMode = 'VI_TO_ZH' | 'ZH_TO_PINYIN';

export interface TestConfig {
  readonly version: 1;
  readonly gradingPolicyVersion: 1;
  readonly questionCount: number;
  readonly formats: readonly TestFormat[];
  readonly typingMode: TestTypingMode;
  readonly script: 'SIMPLIFIED_ONLY' | 'ACCEPT_TRADITIONAL';
  /** M8: targeted review — restrict the Test to these lesson items. */
  readonly focusItemIds?: readonly string[];
}

/** The finalize token the expiry policy uses (one per Test). */
export function expiryToken(testPublicId: string): string {
  return `expired-${testPublicId}`;
}

/** M8: bound for targeted-review item lists. */
export const FOCUS_ITEMS_MAX = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** M8: validate an optional focus-item list (unique public ids, 1..100). */
export function parseFocusItemIds(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > FOCUS_ITEMS_MAX ||
    value.some((v) => typeof v !== 'string' || !UUID.test(v))
  )
    throw new TestConfigError('focusItemIds');
  return [...new Set(value as string[])];
}

export class TestConfigError extends Error {
  constructor(readonly field: string) {
    super(`${field} is invalid`);
    this.name = 'TestConfigError';
  }
}

const FORMATS: readonly TestFormat[] = ['MULTIPLE_CHOICE', 'TYPING'];

/** Validate an untrusted config (teacher assignment or student request). */
export function parseTestConfig(raw: unknown): TestConfig {
  const v = (raw ?? {}) as Record<string, unknown>;
  if (typeof v !== 'object' || Array.isArray(v)) throw new TestConfigError('config');
  const allowed = new Set([
    'questionCount',
    'formats',
    'typingMode',
    'script',
    'version',
    'gradingPolicyVersion',
    'focusItemIds',
  ]);
  for (const key of Object.keys(v)) if (!allowed.has(key)) throw new TestConfigError(key);

  let questionCount: number = TEST_LIMITS.defaultQuestions;
  if (v.questionCount !== undefined) {
    if (
      typeof v.questionCount !== 'number' ||
      !Number.isInteger(v.questionCount) ||
      v.questionCount < 1 ||
      v.questionCount > TEST_LIMITS.maxQuestions
    )
      throw new TestConfigError('questionCount');
    questionCount = v.questionCount;
  }
  let formats: TestFormat[] = [...FORMATS];
  if (v.formats !== undefined) {
    if (
      !Array.isArray(v.formats) ||
      v.formats.length === 0 ||
      v.formats.some((f) => !FORMATS.includes(f as TestFormat))
    )
      throw new TestConfigError('formats');
    formats = FORMATS.filter((f) => (v.formats as unknown[]).includes(f));
  }
  const typingMode = v.typingMode ?? 'VI_TO_ZH';
  if (typingMode !== 'VI_TO_ZH' && typingMode !== 'ZH_TO_PINYIN')
    throw new TestConfigError('typingMode');
  const script = v.script ?? 'SIMPLIFIED_ONLY';
  if (script !== 'SIMPLIFIED_ONLY' && script !== 'ACCEPT_TRADITIONAL')
    throw new TestConfigError('script');
  if (v.version !== undefined && v.version !== 1) throw new TestConfigError('version');
  if (v.gradingPolicyVersion !== undefined && v.gradingPolicyVersion !== 1)
    throw new TestConfigError('gradingPolicyVersion');
  const focusItemIds = parseFocusItemIds(v.focusItemIds);
  return Object.freeze({
    version: 1,
    gradingPolicyVersion: 1,
    questionCount,
    formats: Object.freeze(formats),
    typingMode,
    script,
    ...(focusItemIds ? { focusItemIds: Object.freeze(focusItemIds) } : {}),
  });
}

function rank(seed: string, value: string): string {
  return createHash('sha256').update(`${seed}\u0000${value}`).digest('hex');
}

export interface PlannedTestQuestion {
  readonly position: number;
  readonly itemId: string;
  readonly format: TestFormat;
  readonly mode: 'ZH_TO_VI' | TestTypingMode;
}

/**
 * Deterministic plan: items ordered by a seeded hash, the first N kept, and
 * formats alternated in config order (so both formats are represented).
 */
export function planTest(
  eligibleItemIds: readonly string[],
  config: TestConfig,
  seed: string,
): PlannedTestQuestion[] {
  const ordered = [...new Set(eligibleItemIds)].sort((a, b) =>
    rank(seed, a) < rank(seed, b) ? -1 : 1,
  );
  return ordered.slice(0, config.questionCount).map((itemId, position) => {
    const format = config.formats[position % config.formats.length];
    return {
      position,
      itemId,
      format,
      mode: format === 'MULTIPLE_CHOICE' ? 'ZH_TO_VI' : config.typingMode,
    };
  });
}

export interface ScoredQuestion {
  readonly correct: boolean;
  readonly weight: number;
  readonly answered: boolean;
}

export interface TestScore {
  readonly totalQuestions: number;
  readonly answered: number;
  readonly correct: number;
  readonly points: number;
  readonly maxPoints: number;
  /** Rounded to 1 decimal; null when there is nothing to score. */
  readonly percent: number | null;
}

/** Σ weight·correct / Σ weight over EVERY issued question (unanswered = wrong). */
export function scoreTest(rows: readonly ScoredQuestion[]): TestScore {
  const maxPoints = rows.reduce((sum, r) => sum + r.weight, 0);
  const points = rows.reduce((sum, r) => sum + (r.correct ? r.weight : 0), 0);
  return {
    totalQuestions: rows.length,
    answered: rows.filter((r) => r.answered).length,
    correct: rows.filter((r) => r.correct).length,
    points,
    maxPoints,
    percent: maxPoints ? Math.round((points / maxPoints) * 1000) / 10 : null,
  };
}

/** Deterministic per-question submission token derived from the finalize token. */
export function finalizeSubmissionToken(finalizeToken: string, questionPublicId: string): string {
  return `f${createHash('sha256').update(`${finalizeToken}:${questionPublicId}`).digest('hex').slice(0, 40)}`;
}
