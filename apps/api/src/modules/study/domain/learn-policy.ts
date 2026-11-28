/**
 * M4 — deterministic Learn progression (pure; no I/O, no clock, no randomness).
 *
 * Approved rules (Product Owner, 2026-11-28):
 *   - at most 50 items per session and 200 questions;
 *   - an item is DONE after 2 correct answers including at least 1 typed recall;
 *   - format ladder: first correct answer by recognition (multiple choice,
 *     Chinese → Vietnamese), then typed recall (Vietnamese → Chinese); after a
 *     wrong answer the item drops back to recognition (recovery);
 *   - answered items are re-queued at the END so other items come first
 *     (spacing within the session); an item is EXHAUSTED after 8 attempts;
 *   - a graded position is applied exactly once (idempotent replay).
 *
 * The state holds ids and counters only — never prompts or answer keys.
 */

export const LEARN_LIMITS = Object.freeze({
  maxItems: 50,
  maxQuestions: 200,
  maxAttemptsPerItem: 8,
  sessionTtlMs: 24 * 60 * 60 * 1000,
  correctToComplete: 2,
  recallToComplete: 1,
});

export type LearnFormat = 'MULTIPLE_CHOICE' | 'TYPING';
export type LearnMode = 'ZH_TO_VI' | 'VI_TO_ZH';

export interface LearnItemState {
  readonly correct: number;
  readonly recallCorrect: number;
  readonly attempts: number;
  readonly lastWrong: boolean;
  readonly done: boolean;
  readonly exhausted: boolean;
  readonly removed: boolean;
}

export interface LearnCurrentQuestion {
  readonly position: number;
  readonly itemId: string;
  readonly format: LearnFormat;
  readonly mode: LearnMode;
  readonly questionPublicId: string;
}

export type LearnEndReason = 'COMPLETED' | 'LIMIT' | 'EXPIRED' | 'UNAVAILABLE';

export interface LearnState {
  readonly version: 1;
  /** Remaining item ids in issue order (not done / exhausted / removed). */
  readonly queue: readonly string[];
  readonly items: Readonly<Record<string, LearnItemState>>;
  /** Questions issued so far (also the next question position). */
  readonly issued: number;
  readonly current: LearnCurrentQuestion | null;
  /** Positions already applied (idempotency guard). */
  readonly applied: readonly number[];
  readonly endReason: LearnEndReason | null;
}

export type LearnPlan =
  | { readonly kind: 'CURRENT'; readonly current: LearnCurrentQuestion }
  | { readonly kind: 'END'; readonly reason: LearnEndReason }
  | {
      readonly kind: 'ISSUE';
      readonly position: number;
      readonly itemId: string;
      readonly format: LearnFormat;
      readonly mode: LearnMode;
    };

const EMPTY_ITEM: LearnItemState = Object.freeze({
  correct: 0,
  recallCorrect: 0,
  attempts: 0,
  lastWrong: false,
  done: false,
  exhausted: false,
  removed: false,
});

/** Initial state for a frozen, de-duplicated item snapshot (≤ maxItems, order kept). */
export function initialLearnState(itemIds: readonly string[]): LearnState {
  const unique = [...new Set(itemIds)].slice(0, LEARN_LIMITS.maxItems);
  return Object.freeze({
    version: 1,
    queue: Object.freeze(unique),
    items: Object.freeze(Object.fromEntries(unique.map((id) => [id, EMPTY_ITEM]))),
    issued: 0,
    current: null,
    applied: Object.freeze([]),
    endReason: null,
  });
}

/** The ladder: recognition first and after any mistake, then typed recall. */
export function formatFor(item: LearnItemState): { format: LearnFormat; mode: LearnMode } {
  if (item.correct === 0 || item.lastWrong) return { format: 'MULTIPLE_CHOICE', mode: 'ZH_TO_VI' };
  return { format: 'TYPING', mode: 'VI_TO_ZH' };
}

function endReasonOf(state: LearnState): LearnEndReason {
  const items = Object.values(state.items);
  const required = items.filter((item) => !item.removed);
  if (required.length && required.every((item) => item.done)) return 'COMPLETED';
  return required.length ? 'LIMIT' : 'UNAVAILABLE';
}

/** Decide what `next` returns. Pure. */
export function planNext(state: LearnState): LearnPlan {
  if (state.endReason) return { kind: 'END', reason: state.endReason };
  if (state.current) return { kind: 'CURRENT', current: state.current };
  if (!state.queue.length) return { kind: 'END', reason: endReasonOf(state) };
  if (state.issued >= LEARN_LIMITS.maxQuestions) return { kind: 'END', reason: 'LIMIT' };
  const itemId = state.queue[0];
  return { kind: 'ISSUE', position: state.issued, itemId, ...formatFor(state.items[itemId]) };
}

/** Record that the planned question was materialized. Pure. */
export function markIssued(
  state: LearnState,
  plan: Extract<LearnPlan, { kind: 'ISSUE' }>,
  questionPublicId: string,
): LearnState {
  if (state.current || plan.position !== state.issued) throw new Error('stale learn plan');
  return Object.freeze({
    ...state,
    issued: state.issued + 1,
    current: Object.freeze({
      position: plan.position,
      itemId: plan.itemId,
      format: plan.format,
      mode: plan.mode,
      questionPublicId,
    }),
  });
}

/** An item that can no longer produce questions (removed from the lesson / unusable). */
export function markRemoved(state: LearnState, itemId: string): LearnState {
  const item = state.items[itemId];
  if (!item) return state;
  const next = Object.freeze({
    ...state,
    queue: Object.freeze(state.queue.filter((id) => id !== itemId)),
    items: Object.freeze({ ...state.items, [itemId]: Object.freeze({ ...item, removed: true }) }),
  });
  return next.queue.length ? next : Object.freeze({ ...next, endReason: endReasonOf(next) });
}

export function markEnded(state: LearnState, reason: LearnEndReason): LearnState {
  return state.endReason ? state : Object.freeze({ ...state, current: null, endReason: reason });
}

/**
 * Apply ONE graded answer for `position`. Idempotent: an already-applied
 * position returns the same state with `duplicate: true`. Pure.
 */
export function applyAnswer(
  state: LearnState,
  position: number,
  correct: boolean,
): { state: LearnState; duplicate: boolean } {
  if (state.applied.includes(position)) return { state, duplicate: true };
  const current = state.current;
  if (!current || current.position !== position)
    throw new Error('answer does not match the current question');
  const before = state.items[current.itemId];
  const recall = correct && current.format === 'TYPING';
  const correctCount = before.correct + (correct ? 1 : 0);
  const recallCount = before.recallCorrect + (recall ? 1 : 0);
  const attempts = before.attempts + 1;
  const done =
    correctCount >= LEARN_LIMITS.correctToComplete && recallCount >= LEARN_LIMITS.recallToComplete;
  const exhausted = !done && attempts >= LEARN_LIMITS.maxAttemptsPerItem;
  const item: LearnItemState = Object.freeze({
    correct: correctCount,
    recallCorrect: recallCount,
    attempts,
    lastWrong: !correct,
    done,
    exhausted,
    removed: false,
  });
  const rest = state.queue.filter((id) => id !== current.itemId);
  const queue = done || exhausted ? rest : [...rest, current.itemId];
  const next: LearnState = Object.freeze({
    ...state,
    queue: Object.freeze(queue),
    items: Object.freeze({ ...state.items, [current.itemId]: item }),
    current: null,
    applied: Object.freeze([...state.applied, position]),
    endReason: null,
  });
  const ended = !next.queue.length || next.issued >= LEARN_LIMITS.maxQuestions;
  return {
    state: ended
      ? Object.freeze({ ...next, endReason: next.queue.length ? 'LIMIT' : endReasonOf(next) })
      : next,
    duplicate: false,
  };
}

/** Progress summary for the learner (counts only). */
export function learnProgress(state: LearnState) {
  const items = Object.values(state.items).filter((item) => !item.removed);
  return {
    totalItems: items.length,
    doneItems: items.filter((item) => item.done).length,
    remainingItems: state.queue.length,
    questionsAnswered: state.applied.length,
    questionLimit: LEARN_LIMITS.maxQuestions,
  };
}

/** Defensive parse of persisted JSON state (fail closed on unknown shape). */
export function parseLearnState(value: unknown): LearnState {
  const v = value as Partial<LearnState> | null;
  if (
    !v ||
    v.version !== 1 ||
    !Array.isArray(v.queue) ||
    typeof v.items !== 'object' ||
    v.items === null ||
    typeof v.issued !== 'number' ||
    !Array.isArray(v.applied)
  )
    throw new Error('invalid learn state');
  return v as LearnState;
}
