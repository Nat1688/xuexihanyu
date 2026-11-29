/**
 * Test draft autosave (review fix F2/F3).
 *
 * - Saves for ONE question are strictly sequential and coalesced: while a save is
 *   in flight, later changes wait and only the newest value is sent next. The
 *   server therefore always ends with the last value the student chose, even when
 *   the network would deliver concurrent requests out of order.
 * - Typing is saved after a short pause (debounce), on blur, before submitting and,
 *   best effort, when the page is hidden or unloaded (`keepalive`).
 * - A failed save is shown as failed and retried after a pause.
 * - Unsaved values are mirrored in sessionStorage with the server value they were
 *   based on, so a reload restores what the student typed unless the server draft
 *   changed meanwhile (for example on another device). Values are compared in
 *   Unicode NFC, as the server stores them.
 */

export type DraftValue = string | null;

/** The value the server stores for a raw input (blank = no answer, text in NFC). */
export function draftValue(raw: string): DraftValue {
  return raw.trim() ? raw.normalize('NFC') : null;
}

/** Compare two drafts the way the server does (Unicode NFC). */
function sameDraft(a: DraftValue | undefined, b: DraftValue | undefined): boolean {
  return (a ?? null)?.normalize('NFC') === (b ?? null)?.normalize('NFC');
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface BackupEntry {
  value: DraftValue;
  base: DraftValue;
}

export function draftBackupKey(sessionId: string): string {
  return `clp.test.unsaved.${sessionId}`;
}

function readBackup(storage: DraftStorage | null, key: string): Record<string, BackupEntry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, BackupEntry>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Values to restore after a reload: unsaved local edits whose base still equals
 * the server draft. Anything else is stale and is discarded.
 */
export function restorableDrafts(
  storage: DraftStorage | null,
  sessionId: string,
  serverDrafts: Readonly<Record<string, DraftValue>>,
): Record<string, DraftValue> {
  const backup = readBackup(storage, draftBackupKey(sessionId));
  const restored: Record<string, DraftValue> = {};
  for (const [questionId, entry] of Object.entries(backup)) {
    if (!(questionId in serverDrafts) || !entry || typeof entry !== 'object') continue;
    const value = typeof entry.value === 'string' ? entry.value : null;
    const base = typeof entry.base === 'string' ? entry.base : null;
    if (sameDraft(base, serverDrafts[questionId]) && !sameDraft(value, base))
      restored[questionId] = value;
  }
  return restored;
}

/** Per question: nothing to do, a save is pending or running, or the last save failed. */
export type DraftState = 'idle' | 'saving' | 'failed';

export interface DraftSaverDeps {
  readonly sessionId: string;
  send(questionId: string, value: DraftValue, keepalive: boolean): Promise<unknown>;
  onStateChange(questionId: string, state: DraftState): void;
  onError(questionId: string, error: unknown): void;
  /** Whether a failed save is retried automatically (default: yes). */
  shouldRetry?(error: unknown): boolean;
  readonly storage?: DraftStorage | null;
  readonly delayMs?: number;
  readonly retryMs?: number;
}

export const DRAFT_SAVE_DELAY_MS = 600;
export const DRAFT_RETRY_MS = 3_000;

export class DraftSaver {
  private readonly saved = new Map<string, DraftValue>();
  private readonly desired = new Map<string, DraftValue>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly failed = new Set<string>();
  private closed = false;
  /** No longer the screen's saver: keep saving, but stop touching the local copy. */
  private detached = false;

  constructor(
    private readonly deps: DraftSaverDeps,
    initial: Readonly<Record<string, DraftValue>>,
  ) {
    for (const [questionId, value] of Object.entries(initial)) {
      const v = value === null ? null : value.normalize('NFC');
      this.saved.set(questionId, v);
      this.desired.set(questionId, v);
    }
  }

  get sessionId(): string {
    return this.deps.sessionId;
  }

  /** Record the student's latest input; saved after a pause, or now when `immediate`. */
  change(questionId: string, raw: string, immediate = false): void {
    if (this.closed) return;
    this.desired.set(questionId, draftValue(raw));
    this.schedule(questionId, immediate ? 0 : (this.deps.delayMs ?? DRAFT_SAVE_DELAY_MS));
  }

  /** Save every pending value now and wait until all saves have settled. */
  async flush(): Promise<void> {
    const ids = [...this.desired.keys()];
    for (const id of ids) this.clearTimer(id);
    await Promise.all(ids.map((id) => this.pump(id)));
  }

  /** True while any question has a value the server has not confirmed. */
  hasPending(): boolean {
    for (const id of this.desired.keys()) if (this.isPending(id)) return true;
    return false;
  }

  /** The values not yet confirmed by the server (what the student currently sees). */
  pendingValues(): Record<string, DraftValue> {
    const out: Record<string, DraftValue> = {};
    for (const [id, value] of this.desired) if (this.isPending(id)) out[id] = value;
    return out;
  }

  /**
   * Page is going away: send unsaved values with `keepalive` (best effort). A
   * question whose save is already on the wire is skipped, so requests for one
   * question never overtake each other; its local copy restores it on reload.
   */
  flushOnUnload(): void {
    if (this.closed) return;
    for (const [id, value] of this.desired) {
      if (sameDraft(value, this.saved.get(id)) || this.running.has(id)) continue;
      this.clearTimer(id);
      this.deps.send(id, value, true).catch(() => undefined);
    }
  }

  /** Stop writing the local copy (a newer screen owns it); pending saves still run. */
  detach(): void {
    this.detached = true;
  }

  /** The Test is no longer editable: stop saving and forget local copies. */
  close(): void {
    this.closed = true;
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    if (this.detached) return;
    try {
      this.deps.storage?.removeItem(draftBackupKey(this.deps.sessionId));
    } catch {
      // Storage unavailable: nothing to clear.
    }
  }

  private isPending(id: string): boolean {
    return (
      this.running.has(id) ||
      this.timers.has(id) ||
      !sameDraft(this.desired.get(id), this.saved.get(id))
    );
  }

  private schedule(id: string, delayMs: number): void {
    this.clearTimer(id);
    if (delayMs <= 0) {
      void this.pump(id);
    } else {
      this.timers.set(
        id,
        setTimeout(() => {
          this.timers.delete(id);
          void this.pump(id);
        }, delayMs),
      );
    }
    this.notify(id);
  }

  private clearTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(id);
  }

  private pump(id: string): Promise<void> {
    const running = this.running.get(id);
    if (running) return running;
    let retry = false;
    const work = (async () => {
      while (!this.closed) {
        const want = this.desired.get(id);
        if (want === undefined || sameDraft(want, this.saved.get(id))) break;
        try {
          await this.deps.send(id, want, false);
          this.saved.set(id, want);
          this.failed.delete(id);
        } catch (error) {
          this.failed.add(id);
          this.deps.onError(id, error);
          retry = this.deps.shouldRetry?.(error) ?? true;
          break;
        }
      }
    })().finally(() => {
      this.running.delete(id);
      if (retry && !this.closed && !this.timers.has(id)) {
        this.schedule(id, this.deps.retryMs ?? DRAFT_RETRY_MS);
      } else {
        this.notify(id);
      }
    });
    this.running.set(id, work);
    this.notify(id);
    return work;
  }

  private notify(id: string): void {
    this.writeBackup();
    const state: DraftState = !this.isPending(id)
      ? 'idle'
      : this.failed.has(id)
        ? 'failed'
        : 'saving';
    this.deps.onStateChange(id, state);
  }

  private writeBackup(): void {
    const storage = this.deps.storage;
    if (!storage || this.closed || this.detached) return;
    const entries: Record<string, BackupEntry> = {};
    for (const [id, value] of this.desired) {
      const base = this.saved.get(id) ?? null;
      if (!sameDraft(value, base)) entries[id] = { value, base };
    }
    const key = draftBackupKey(this.deps.sessionId);
    try {
      if (Object.keys(entries).length) storage.setItem(key, JSON.stringify(entries));
      else storage.removeItem(key);
    } catch {
      // Storage full or unavailable: the server save still runs.
    }
  }
}
