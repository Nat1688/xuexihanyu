/**
 * Review fix F2/F3 — Test draft autosave ordering, debounce and reload restore.
 */
import {
  clearTestDrafts,
  closeDraftSaver,
  draftClock,
  DraftSaver,
  draftBackupKey,
  draftSaverFor,
  type DraftScreen,
  restorableDrafts,
  sameDraft,
  type DraftState,
  type DraftStorage,
  type DraftValue,
} from '../src/study/test-drafts';
import { studentApi } from '../src/api/client';

jest.mock('../src/config/public-config', () => ({
  getPublicConfig: () => ({ apiBaseUrl: '/api' }),
}));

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

function harness(
  initial: Record<string, DraftValue> = { q1: null, q2: null },
  options: {
    storage?: ReturnType<typeof memoryStorage>;
    retry?: boolean;
    sessionId?: string;
    attach?: boolean;
  } = {},
) {
  const states: Record<string, DraftState> = {};
  const calls: Call[] = [];
  /** What the "server" holds, applied in the order requests ARRIVE (resolve). */
  const server: Record<string, DraftValue> = { ...initial };
  const errors: unknown[] = [];
  const storage = options.storage ?? memoryStorage();
  const saver = new DraftSaver(
    {
      sessionId: options.sessionId ?? 'S1',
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
      shouldRetry: () => options.retry ?? true,
      retryMs: 3_000,
    },
    initial,
  );
  const screen: DraftScreen = {
    onStateChange: (q, state) => void (states[q] = state),
    onError: (_q, error) => errors.push(error),
  };
  if (options.attach ?? true) saver.attach(screen);
  return { saver, calls, server, errors, storage, states, screen };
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

  it('review L1: the unload flush never sends a second request for a question already on the wire', () => {
    const { saver, calls } = harness();
    saver.change('q1', 'A', true); // in flight
    saver.change('q1', 'B', true); // waits for A
    saver.change('q2', '你好', false); // nothing in flight
    saver.flushOnUnload();
    expect(calls.map((c) => [c.questionId, c.value, c.keepalive])).toEqual([
      ['q1', 'A', false],
      ['q2', '你好', true],
    ]);
  });

  it('review L2: values are compared in NFC, so a decomposed draft is not thrown away as stale', async () => {
    const nfd = 'nǐ'.normalize('NFD'); // decomposed: n + i + combining caron
    const storage = memoryStorage();
    const { saver } = harness({ q1: 'nǐ', q2: null }, { storage });
    saver.change('q1', nfd + ' hǎo', false);
    // The server stores NFC; the local copy must still match its base after reload.
    expect(restorableDrafts(storage, 'S1', { q1: 'nǐ'.normalize('NFD'), q2: null })).toEqual({
      q1: (nfd + ' hǎo').normalize('NFC'),
    });
    // Re-sending the same text in another normal form is not a pending change.
    const same = harness({ q1: 'nǐ', q2: null });
    same.saver.change('q1', 'nǐ'.normalize('NFD'), true);
    await tick();
    expect(same.calls).toHaveLength(0);
    expect(same.saver.hasPending()).toBe(false);
  });

  it('review L3: a failed save is reported as failed and retried automatically', async () => {
    jest.useFakeTimers();
    const { saver, calls, states } = harness();
    saver.change('q1', 'A', true);
    calls[0].reject(new Error('offline'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(states.q1).toBe('retrying');
    jest.advanceTimersByTime(3_000);
    expect(calls).toHaveLength(2);
    expect(states.q1).toBe('saving');
    calls[1].resolve();
    jest.useRealTimers();
    await tick();
    expect(states.q1).toBe('idle');
  });

  it('review L3: a refused save (shouldRetry false) is not retried in a loop', async () => {
    jest.useFakeTimers();
    const { saver, calls, states } = harness(undefined, { retry: false });
    saver.change('q1', 'A', true);
    calls[0].reject(new Error('400'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(60_000);
    expect(calls).toHaveLength(1);
    expect(states.q1).toBe('failed');
  });

  it('review N1: a screen that went away stops retrying, so it cannot overwrite a newer answer', async () => {
    jest.useFakeTimers();
    const { saver, calls, screen, server } = harness();
    saver.change('q1', 'A', true);
    saver.detach(screen); // the student left the Test screen
    calls[0].reject(new Error('offline'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(60_000);
    expect(calls).toHaveLength(1); // no retry loop without a screen
    // The reopened screen takes over the SAME saver and resumes the pending value.
    const states: Record<string, DraftState> = {};
    saver.attach({ onStateChange: (q, st) => void (states[q] = st), onError: () => undefined });
    expect(calls.map((c) => c.value)).toEqual(['A', 'A']);
    saver.change('q1', 'B', true); // waits for the resumed request
    calls[1].resolve();
    jest.useRealTimers();
    await tick();
    calls[2].resolve();
    await tick();
    expect(calls.map((c) => c.value)).toEqual(['A', 'A', 'B']);
    expect(server.q1).toBe('B');
    expect(states.q1).toBe('idle');
  });

  it('review N1: one saver per Test session; a closed Test gets a new one', () => {
    const make = () => harness(undefined, { sessionId: 'S-reg', attach: false }).saver;
    const first = draftSaverFor('S-reg', make);
    expect(draftSaverFor('S-reg', make)).toBe(first);
    closeDraftSaver('S-reg');
    expect(first.isClosed).toBe(true);
    expect(draftSaverFor('S-reg', make)).not.toBe(first);
    closeDraftSaver('S-reg');
  });

  it('review N2: a refused save is "failed" (waits for the student), a network error is "retrying"', async () => {
    const refused = harness(undefined, { retry: false });
    refused.saver.change('q1', 'A', true);
    refused.calls[0].reject(new Error('400'));
    await tick();
    expect(refused.states.q1).toBe('failed');
    jest.useFakeTimers();
    const offline = harness();
    offline.saver.change('q1', 'A', true);
    offline.calls[0].reject(new Error('offline'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(offline.states.q1).toBe('retrying');
    offline.saver.close();
  });

  it('review N4: currentValues() includes answers already saved', async () => {
    const { saver, calls } = harness({ q1: null, q2: null });
    saver.change('q1', 'A', true);
    calls[0].resolve();
    await tick();
    expect(saver.currentValues()).toEqual({ q1: 'A', q2: null });
  });

  it('review N5: a keepalive save is tracked; a later change waits for it', async () => {
    const { saver, calls, server } = harness();
    saver.change('q1', 'A', false);
    saver.flushOnUnload(); // keepalive A on the wire
    expect(saver.hasPending()).toBe(true);
    saver.change('q1', 'B', true); // page came back (bfcache) and the student changes it
    expect(calls.map((c) => [c.value, c.keepalive])).toEqual([['A', true]]);
    calls[0].resolve();
    await tick();
    expect(calls.map((c) => [c.value, c.keepalive])).toEqual([
      ['A', true],
      ['B', false],
    ]);
    calls[1].resolve();
    await tick();
    expect(server.q1).toBe('B');
  });

  it('review N6: reverting to the saved value clears the failed state', async () => {
    const { saver, calls, states } = harness({ q1: 'X', q2: null }, { retry: false });
    saver.change('q1', 'A', true);
    calls[0].reject(new Error('400'));
    await tick();
    expect(states.q1).toBe('failed');
    saver.change('q1', 'X', true);
    await tick();
    expect(states.q1).toBe('idle');
    saver.change('q1', 'Y', false);
    expect(states.q1).toBe('saving');
    saver.close();
  });

  it('review M1: pendingValues() returns what the student sees but the server has not confirmed', async () => {
    const { saver, calls } = harness({ q1: 'A', q2: null });
    saver.change('q2', '你好', true);
    expect(saver.pendingValues()).toEqual({ q2: '你好' });
    calls[0].resolve();
    await tick();
    expect(saver.pendingValues()).toEqual({});
  });

  it('review N3: a restored NFC choice still matches an option authored in NFD', () => {
    const option = 'xin chào'.normalize('NFD');
    const restored = 'xin chào'.normalize('NFC');
    expect(restored === option).toBe(false);
    expect(sameDraft(restored, option)).toBe(true);
    expect(sameDraft(null, option)).toBe(false);
  });

  it('review M-1: a reused saver takes a newer server draft for questions with nothing pending', async () => {
    const { saver, calls } = harness({ q1: null, q2: null });
    saver.change('q1', 'A', true);
    calls[0].resolve();
    await tick();
    saver.change('q2', 'typing', false); // still pending locally
    const since = draftClock();
    // Reopened later: the server has B for q1 (changed on a phone) and nothing for q2.
    saver.syncServer({ q1: 'B', q2: null }, since);
    expect(saver.currentValues()).toEqual({ q1: 'B', q2: 'typing' });
    expect(saver.hasPending()).toBe(true); // only q2
    expect(saver.pendingValues()).toEqual({ q2: 'typing' });
    saver.close();
  });

  it('review M-1: a save confirmed after the view was requested is newer than that view', async () => {
    const { saver, calls } = harness({ q1: null, q2: null });
    const since = draftClock(); // view requested now ...
    saver.change('q1', 'A', true);
    calls[0].resolve(); // ... and this save is confirmed before the view arrives
    await tick();
    saver.syncServer({ q1: null, q2: null }, since);
    expect(saver.currentValues().q1).toBe('A');
  });

  it('review L-1: flush() also waits for the save that follows a keepalive request', async () => {
    const { saver, calls } = harness();
    saver.change('q1', 'A', false);
    saver.flushOnUnload(); // keepalive A
    saver.change('q1', 'B', false);
    const flushed = saver.flush();
    calls[0].reject(new Error('offline')); // the keepalive fails
    await tick();
    expect(calls.map((c) => [c.value, c.keepalive])).toEqual([
      ['A', true],
      ['B', false],
    ]);
    calls[1].resolve();
    await flushed;
    expect(saver.hasPending()).toBe(false);
  });

  it('review L-2: the failure of a value the student already replaced is not shown', async () => {
    const { saver, calls, states, errors } = harness();
    saver.change('q1', 'A', true);
    saver.change('q1', 'B', true); // replaced while A is on the wire
    calls[0].reject(new Error('offline'));
    await tick();
    expect(errors).toHaveLength(0);
    expect(calls.map((c) => c.value)).toEqual(['A', 'B']);
    expect(states.q1).toBe('saving');
    calls[1].resolve();
    await tick();
    expect(states.q1).toBe('idle');
  });

  it('review L-3: reopening does not re-send a value the server refused', async () => {
    const { saver, calls, screen } = harness(undefined, { retry: false });
    saver.change('q1', 'A', true);
    calls[0].reject(new Error('400'));
    await tick();
    saver.detach(screen);
    saver.attach(screen);
    await tick();
    expect(calls).toHaveLength(1);
    saver.close();
  });

  it('review L-4: logging out stops every saver and removes unsaved answers but keeps submit tokens', () => {
    const storage = memoryStorage() as ReturnType<typeof memoryStorage> & Partial<Storage>;
    Object.defineProperty(storage, 'length', { get: () => storage.data.size });
    storage.key = (i: number) => [...storage.data.keys()][i] ?? null;
    storage.setItem('clp.test.unsaved.S9', '{"q1":{"value":"secret","base":null}}');
    storage.setItem('clp.test.submit.S9', 'token');
    storage.setItem('other.key', 'kept');
    const make = () => harness(undefined, { sessionId: 'S9', attach: false, storage }).saver;
    const saver = draftSaverFor('S9', make);
    clearTestDrafts(storage);
    expect(saver.isClosed).toBe(true);
    // The submit token is an idempotency key: dropping it would leave a Test caught
    // mid-submit unfinalizable after logging back in (re-review finding 1).
    expect([...storage.data.keys()].sort()).toEqual(['clp.test.submit.S9', 'other.key']);
    expect(draftSaverFor('S9', make)).not.toBe(saver);
    closeDraftSaver('S9');
  });

  it('review finding 2: an expired-session logout (401) clears unsaved answers', async () => {
    const storage = memoryStorage() as ReturnType<typeof memoryStorage> & Partial<Storage>;
    Object.defineProperty(storage, 'length', { get: () => storage.data.size });
    storage.key = (i: number) => [...storage.data.keys()][i] ?? null;
    storage.setItem('clp.test.unsaved.S8', '{"q1":{"value":"secret","base":null}}');
    const originalFetch = global.fetch;
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const originalDocument = Object.getOwnPropertyDescriptor(global, 'document');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    Object.defineProperty(global, 'document', { configurable: true, value: { cookie: '' } });
    global.fetch = jest.fn(async () => new Response('{}', { status: 401 }));
    try {
      await expect(studentApi.logout()).rejects.toBeTruthy();
      expect(storage.data.has('clp.test.unsaved.S8')).toBe(false);
    } finally {
      global.fetch = originalFetch;
      if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
      else Reflect.deleteProperty(globalThis, 'sessionStorage');
      if (originalDocument) Object.defineProperty(global, 'document', originalDocument);
      else Reflect.deleteProperty(global, 'document');
    }
  });

  it('release audit HIGH-2: a logout that fails (not 401) keeps the open Test saving', async () => {
    const storage = memoryStorage() as ReturnType<typeof memoryStorage> & Partial<Storage>;
    Object.defineProperty(storage, 'length', { get: () => storage.data.size });
    storage.key = (i: number) => [...storage.data.keys()][i] ?? null;
    const { saver, calls } = harness(undefined, { sessionId: 'S7', storage });
    expect(draftSaverFor('S7', () => saver)).toBe(saver);
    const originalFetch = global.fetch;
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const originalDocument = Object.getOwnPropertyDescriptor(global, 'document');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    Object.defineProperty(global, 'document', { configurable: true, value: { cookie: '' } });
    global.fetch = jest.fn(async () => new Response('{}', { status: 503 }));
    try {
      await expect(studentApi.logout()).rejects.toBeTruthy();
      // Still signed in and still on the Test: a new answer is saved, not dropped.
      expect(saver.isClosed).toBe(false);
      saver.change('q2', 'B', true);
      await tick();
      expect(calls.map((c) => c.value)).toEqual(['B']);
      calls[0].resolve();
      await saver.flush();
      expect(saver.hasPending()).toBe(false);
    } finally {
      global.fetch = originalFetch;
      if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
      else Reflect.deleteProperty(globalThis, 'sessionStorage');
      if (originalDocument) Object.defineProperty(global, 'document', originalDocument);
      else Reflect.deleteProperty(global, 'document');
      closeDraftSaver('S7');
    }
  });
});
