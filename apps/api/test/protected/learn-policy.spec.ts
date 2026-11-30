/** M4 — pure Learn progression rules. */
import {
  LEARN_LIMITS,
  applyAnswer,
  initialLearnState,
  learnProgress,
  markIssued,
  markRemoved,
  planNext,
  type LearnState,
} from '../../src/modules/study/domain/learn-policy';

/** Issue the next planned question and answer it; returns the new state and the plan used. */
function step(state: LearnState, correct: boolean) {
  const plan = planNext(state);
  if (plan.kind !== 'ISSUE') throw new Error(`expected ISSUE, got ${plan.kind}`);
  const issued = markIssued(state, plan, `q-${plan.position}`);
  return { state: applyAnswer(issued, plan.position, correct).state, plan };
}

describe('M4 Learn policy', () => {
  it('freezes a de-duplicated snapshot of at most 50 items', () => {
    const ids = Array.from({ length: 60 }, (_v, i) => `i${i % 55}`);
    const state = initialLearnState(ids);
    expect(state.queue).toHaveLength(LEARN_LIMITS.maxItems);
    expect(state.queue[0]).toBe('i0');
  });

  it('ladder: recognition (MCQ ZH→VI) first, then typed recall (VI→ZH); DONE after 2 correct incl. 1 typed', () => {
    let state = initialLearnState(['a']);
    let r = step(state, true);
    expect(r.plan).toMatchObject({ format: 'MULTIPLE_CHOICE', mode: 'ZH_TO_VI', itemId: 'a' });
    r = step(r.state, true);
    expect(r.plan).toMatchObject({ format: 'TYPING', mode: 'VI_TO_ZH' });
    state = r.state;
    expect(state.items.a).toMatchObject({ correct: 2, recallCorrect: 1, done: true });
    expect(planNext(state)).toEqual({ kind: 'END', reason: 'COMPLETED' });
  });

  it('two correct recognitions are NOT enough; recall is required', () => {
    let state = initialLearnState(['a']);
    state = step(state, true).state; // MCQ correct
    const second = step(state, false); // TYPING wrong → back to MCQ
    expect(second.plan.format).toBe('TYPING');
    const third = step(second.state, true); // MCQ correct (recovery)
    expect(third.plan.format).toBe('MULTIPLE_CHOICE');
    expect(third.state.items.a).toMatchObject({ correct: 2, recallCorrect: 0, done: false });
    const fourth = step(third.state, true);
    expect(fourth.plan.format).toBe('TYPING');
    expect(fourth.state.items.a.done).toBe(true);
  });

  it('wrong answers re-queue the item at the end (other items first) and recover via MCQ', () => {
    let state = initialLearnState(['a', 'b']);
    const first = step(state, false); // a wrong
    expect(first.state.queue).toEqual(['b', 'a']);
    const second = step(first.state, true); // b
    expect(second.plan.itemId).toBe('b');
    const third = step(second.state, true); // a again, MCQ because lastWrong
    expect(third.plan).toMatchObject({ itemId: 'a', format: 'MULTIPLE_CHOICE' });
    state = third.state;
    expect(state.items.a).toMatchObject({ correct: 1, attempts: 2, lastWrong: false });
  });

  it('returns the SAME current question until it is answered (concurrent/duplicate next)', () => {
    const state = initialLearnState(['a', 'b']);
    const plan = planNext(state);
    if (plan.kind !== 'ISSUE') throw new Error('expected ISSUE');
    const issued = markIssued(state, plan, 'q-0');
    expect(planNext(issued)).toEqual({ kind: 'CURRENT', current: issued.current });
    expect(() => markIssued(issued, plan, 'q-dup')).toThrow();
  });

  it('applies a graded position exactly once (idempotent replay)', () => {
    const state = initialLearnState(['a']);
    const plan = planNext(state);
    if (plan.kind !== 'ISSUE') throw new Error('expected ISSUE');
    const once = applyAnswer(markIssued(state, plan, 'q-0'), 0, true);
    const twice = applyAnswer(once.state, 0, true);
    expect(twice.duplicate).toBe(true);
    expect(twice.state).toBe(once.state);
    expect(once.state.items.a.correct).toBe(1);
  });

  it('exhausts an item after 8 attempts and ends with LIMIT, not COMPLETED', () => {
    let state = initialLearnState(['a']);
    for (let i = 0; i < LEARN_LIMITS.maxAttemptsPerItem; i += 1) state = step(state, false).state;
    expect(state.items.a.exhausted).toBe(true);
    expect(planNext(state)).toEqual({ kind: 'END', reason: 'LIMIT' });
  });

  it('caps the session at 200 questions', () => {
    const ids = Array.from({ length: 50 }, (_v, i) => `i${i}`);
    let state = initialLearnState(ids);
    for (let i = 0; i < LEARN_LIMITS.maxQuestions; i += 1) state = step(state, i % 3 === 0).state;
    expect(state.issued).toBe(200);
    expect(planNext(state)).toEqual({ kind: 'END', reason: 'LIMIT' });
  });

  it('is deterministic: the same answers produce the same plans', () => {
    const run = () => {
      let state = initialLearnState(['a', 'b', 'c']);
      const plans: string[] = [];
      for (const correct of [true, false, true, true, false, true, true, true, true, true]) {
        const r = step(state, correct);
        plans.push(`${r.plan.itemId}:${r.plan.format}`);
        state = r.state;
        if (planNext(state).kind === 'END') break;
      }
      return plans;
    };
    expect(run()).toEqual(run());
  });

  it('removed items (no longer in the lesson) do not block completion', () => {
    let state = initialLearnState(['a', 'b']);
    state = markRemoved(state, 'b');
    state = step(state, true).state;
    state = step(state, true).state;
    expect(planNext(state)).toEqual({ kind: 'END', reason: 'COMPLETED' });
    expect(learnProgress(state)).toMatchObject({ totalItems: 1, doneItems: 1 });
  });
});
