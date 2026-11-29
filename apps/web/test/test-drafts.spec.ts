/**
 * Review fix F2/F3 — Test draft autosave ordering, debounce and reload restore.
 */
import {
  DraftSaver,
  draftBackupKey,
  restorableDrafts,
  type DraftStorage,
  type DraftValue,
} from '../src/study/test-drafts';

interface Call {
  questionId: string;
  value: DraftValue;
  keepalive: boolean;
  resolve: () => void;
  reject: (error: unknown) => void;
}

function memoryStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function harness(initial: Record<string, DraftValue> = { q1: null, q2: null }) {
  const calls: Call[] = [];
  /** What the "server" holds, applied in the order requests ARRIVE (resolve). */
  const server: Record<string, DraftValue> = { ...initial };
  const errors: unknown[] = [];
  const storage = memoryStorage();
  const saver = new DraftSaver(
    {
      sessionId: 'S1',
      storage,
      delayMs: 600,
      send: (questionId, value, keepalive) =>
        new Promise<void>((resolve, reject) => {
          calls.push({
            questionId,
            value,
            keepalive,
            resolve: () => {
              server[questionId] = value;
              resolve();
            },
            reject,
          });
        }),
      onPendingChange: () => undefined,
      onError: (_q, error) => errors.push(error),
    },
    initial,
  );
  return { saver, calls, server, errors, storage };
}

const tick = () => new Promise((r) => setImmediate(r));

describe('DraftSaver (review fix F2/F3)', () => {
  afterEach(() => jest.useRealTimers());

  it('never lets an older choice overwrite a newer one: one request at a time per question', async () => {
    const { saver, calls, server } = harness();
    saver.change('q1', 'cảm ơn', true);
    saver.change('q1', 'xin chào', true);
    // Only the first request is on the wire; the second waits for it.
    expect(calls.map((c) => c.value)).toEqual(['cảm ơn']);
    expect(saver.hasPending()).toBe(true);
    calls[0].resolve();
    await tick();
    expect(calls.map((c) => c.value)).toEqual(['cảm ơn', 'xin chào']);
    calls[1].resolve();
    await tick();
    expect(server.q1).toBe('xin chào');
    expect(saver.hasPending()).toBe(false);
  });

  it('coalesces rapid changes: only the newest pending value is sent next', async () => {
    const { saver, calls, server } = harness();
    saver.change('q1', 'A', true);
    saver.change('q1', 'B', true);
    saver.change('q1', 'C', true);
    calls[0].resolve();
    await tick();
    expect(calls.map((c) => c.value)).toEqual(['A', 'C']);
    calls[1].resolve();
    await tick();
    expect(server.q1).toBe('C');
  });

  it('saves typing after a pause, and flush() sends it immediately', async () => {
    jest.useFakeTimers();
    const { saver, calls } = harness();
    saver.change('q2', '你', false);
    saver.change('q2', '你好', false);
    expect(calls).toHaveLength(0);
    jest.advanceTimersByTime(600);
    expect(calls.map((c) => c.value)).toEqual(['你好']);
    calls[0].resolve();
    jest.useRealTimers();
    await tick();
    saver.change('q2', '你好吗', false);
    const flushed = saver.flush();
    expect(calls.map((c) => c.value)).toEqual(['你好', '你好吗']);
    calls[1].resolve();
    await flushed;
    expect(saver.hasPending()).toBe(false);
  });

  it('keeps unsaved input in sessionStorage and restores it after a reload', () => {
    const { saver, storage } = harness();
    saver.change('q2', '你好', false); // still typing, nothing sent yet
    expect(JSON.parse(storage.data.get(draftBackupKey('S1'))!)).toEqual({
      q2: { value: '你好', base: null },
    });
    // Reload: the server still has the base value -> restore the typed text.
    expect(restorableDrafts(storage, 'S1', { q1: null, q2: null })).toEqual({ q2: '你好' });
    // The server draft changed meanwhile (other device) -> the local copy is stale.
    expect(restorableDrafts(storage, 'S1', { q1: null, q2: '再见' })).toEqual({});
    saver.close();
    expect(storage.data.has(draftBackupKey('S1'))).toBe(false);
  });

  it('sends unsaved values with keepalive when the page is hidden', () => {
    const { saver, calls } = harness();
    saver.change('q2', '你好', false);
    saver.flushOnUnload();
    expect(calls).toEqual([
      expect.objectContaining({ questionId: 'q2', value: '你好', keepalive: true }),
    ]);
  });

  it('reports a failed save and stays pending so submit can refuse', async () => {
    const { saver, calls, errors } = harness();
    saver.change('q1', 'A', true);
    calls[0].reject(new Error('offline'));
    await tick();
    expect(errors).toHaveLength(1);
    expect(saver.hasPending()).toBe(true);
    // A retry (blur / submit) sends it again.
    const retry = saver.flush();
    calls[1].resolve();
    await retry;
    expect(saver.hasPending()).toBe(false);
  });

  it('a blank answer is stored as no answer', async () => {
    const { saver, calls } = harness({ q1: 'A' });
    saver.change('q1', '   ', true);
    expect(calls[0].value).toBeNull();
  });
});
