/**
 * Test draft autosave (review fix F2/F3).
 *
 * - Saves for ONE question are strictly sequential and coalesced: while a save is
 *   in flight, later changes wait and only the newest value is sent next. The
 *   server therefore always ends with the last value the student chose, even when
 *   the network would deliver concurrent requests out of order.
 * - Typing is saved after a short pause (debounce), on blur, before submitting and,
 *   best effort, when the page is hidden or unloaded (`keepalive`).
 * - Unsaved values are mirrored in sessionStorage with the server value they were
 *   based on, so a reload restores what the student typed unless the server draft
 *   changed meanwhile (for example on another device).
 */

export type DraftValue = string | null;

/** The value the server stores for a raw input (blank = no answer). */
export function draftValue(raw: string): DraftValue {
  return raw.trim() ? raw : null;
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
    if (base === serverDrafts[questionId] && value !== base) restored[questionId] = value;
  }
  return restored;
}

export interface DraftSaverDeps {
  readonly sessionId: string;
  send(questionId: string, value: DraftValue, keepalive: boolean): Promise<unknown>;
  onPendingChange(questionId: string, pending: boolean): void;
  onError(questionId: string, error: unknown): void;
  readonly storage?: DraftStorage | null;
  readonly delayMs?: number;
}

export const DRAFT_SAVE_DELAY_MS = 600;

export class DraftSaver {
  private readonly saved = new Map<string, DraftValue>();
  private readonly desired = new Map<string, DraftValue>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private closed = false;

  constructor(
    private readonly deps: DraftSaverDeps,
    initial: Readonly<Record<string, DraftValue>>,
  ) {
    for (const [questionId, value] of Object.entries(initial)) {
      this.saved.set(questionId, value);
      this.desired.set(questionId, value);
    }
  }

  get sessionId(): string {
    return this.deps.sessionId;
  }

  /** Record the student's latest input; saved after a pause, or now when `immediate`. */
  change(questionId: string, raw: string, immediate = false): void {
    if (this.closed) return;
    this.desired.set(questionId, draftValue(raw));
    this.clearTimer(questionId);
    if (immediate) {
      void this.pump(questionId);
    } else {
      this.timers.set(
        questionId,
        setTimeout(() => {
          this.timers.delete(questionId);
          void this.pump(questionId);
        }, this.deps.delayMs ?? DRAFT_SAVE_DELAY_MS),
      );
    }
    this.notify(questionId);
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

  /** Page is going away: send unsaved values with `keepalive` (best effort). */
  flushOnUnload(): void {
    if (this.closed) return;
    for (const [id, value] of this.desired) {
      if (value === this.saved.get(id)) continue;
      this.clearTimer(id);
      this.deps.send(id, value, true).catch(() => undefined);
    }
  }

  /** The Test is no longer editable: stop saving and forget local copies. */
  close(): void {
    this.closed = true;
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    try {
      this.deps.storage?.removeItem(draftBackupKey(this.deps.sessionId));
    } catch {
      // Storage unavailable: nothing to clear.
    }
  }

  private isPending(id: string): boolean {
    return (
      this.running.has(id) || this.timers.has(id) || this.desired.get(id) !== this.saved.get(id)
    );
  }

  private clearTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(id);
  }

  private pump(id: string): Promise<void> {
    const running = this.running.get(id);
    if (running) return running;
    const work = (async () => {
      while (!this.closed) {
        const want = this.desired.get(id);
        if (want === undefined || want === this.saved.get(id)) break;
        try {
          await this.deps.send(id, want, false);
          this.saved.set(id, want);
        } catch (error) {
          this.deps.onError(id, error);
          break;
        }
      }
    })().finally(() => {
      this.running.delete(id);
      this.notify(id);
    });
    this.running.set(id, work);
    this.notify(id);
    return work;
  }

  private notify(id: string): void {
    this.writeBackup();
    this.deps.onPendingChange(id, this.isPending(id));
  }

  private writeBackup(): void {
    const storage = this.deps.storage;
    if (!storage || this.closed) return;
    const entries: Record<string, BackupEntry> = {};
    for (const [id, value] of this.desired) {
      const base = this.saved.get(id) ?? null;
      if (value !== base) entries[id] = { value, base };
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
