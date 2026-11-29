/**
 * Test draft autosave (review fix F2/F3).
 *
 * - ONE saver per Test session in this tab (`draftSaverFor`): a reopened Test
 *   screen takes over the saver of the screen it replaces, so two savers never
 *   send drafts for the same question.
 * - Saves for one question are strictly sequential and coalesced: while a save
 *   (including a keepalive one) is on the wire, later changes wait and only the
 *   newest value is sent next. The server therefore always ends with the last
 *   value the student chose, even when the network would reorder requests.
 * - Typing is saved after a short pause (debounce), on blur, before submitting and,
 *   best effort, on `pagehide` (`keepalive`).
 * - A failed save is shown as failed; network and server errors are retried
 *   while a screen shows the Test. Without a screen the saver stops retrying and
 *   the local copy restores the value when the Test is reopened.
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
export function sameDraft(a: DraftValue | undefined, b: DraftValue | undefined): boolean {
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

/**
 * Per question: nothing to do; a save is pending or running; the last save failed
 * and is retried automatically; or it failed and waits for the student.
 */
export type DraftState = 'idle' | 'saving' | 'retrying' | 'failed';

/** The screen currently showing the Test. */
export interface DraftScreen {
  onStateChange(questionId: string, state: DraftState): void;
  onError(questionId: string, error: unknown): void;
}

export interface DraftSaverDeps {
  readonly sessionId: string;
  send(questionId: string, value: DraftValue, keepalive: boolean): Promise<unknown>;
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
  private readonly retrying = new Set<string>();
  private readonly failed = new Set<string>();
  private screen: DraftScreen | null = null;
  private closed = false;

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

  get isClosed(): boolean {
    return this.closed;
  }

  /** A screen shows the Test: it receives state changes and errors; pending saves resume. */
  attach(screen: DraftScreen): void {
    this.screen = screen;
    for (const id of this.desired.keys()) {
      if (this.isPending(id) && !this.running.has(id) && !this.timers.has(id)) this.schedule(id, 0);
      else this.notify(id);
    }
  }

  /** The screen went away. Saves on the wire finish; failures are no longer retried. */
  detach(screen: DraftScreen): void {
    if (this.screen === screen) this.screen = null;
  }

  /** Record the student's latest input; saved after a pause, or now when `immediate`. */
  change(questionId: string, raw: string, immediate = false): void {
    if (this.closed) return;
    this.desired.set(questionId, draftValue(raw));
    this.failed.delete(questionId);
    this.retrying.delete(questionId);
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

  /** What the student last entered for every question (saved or not). */
  currentValues(): Record<string, DraftValue> {
    return Object.fromEntries(this.desired);
  }

  /** The values not yet confirmed by the server. */
  pendingValues(): Record<string, DraftValue> {
    const out: Record<string, DraftValue> = {};
    for (const [id, value] of this.desired) if (this.isPending(id)) out[id] = value;
    return out;
  }

  /**
   * Page is going away: send unsaved values with `keepalive` (best effort). A
   * question whose save is already on the wire is skipped; a keepalive save is
   * tracked like any other, so nothing overtakes it if the page comes back.
   */
  flushOnUnload(): void {
    if (this.closed) return;
    for (const [id, value] of this.desired) {
      if (sameDraft(value, this.saved.get(id)) || this.running.has(id)) continue;
      this.clearTimer(id);
      this.track(
        id,
        this.deps.send(id, value, true).then(
          () => {
            this.saved.set(id, value);
            this.failed.delete(id);
          },
          () => undefined,
        ),
      );
    }
  }

  /** The Test is no longer editable: stop saving and forget local copies. */
  close(): void {
    this.closed = true;
    this.screen = null;
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    if (registry.get(this.deps.sessionId) === this) registry.delete(this.deps.sessionId);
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

  /** Register a request on the wire for `id`; when it settles, continue with newer input. */
  private track(id: string, request: Promise<void>): Promise<void> {
    const work = request.finally(() => {
      this.running.delete(id);
      if (
        !this.closed &&
        this.screen &&
        !this.timers.has(id) &&
        !this.failed.has(id) &&
        !sameDraft(this.desired.get(id), this.saved.get(id))
      ) {
        this.schedule(id, 0);
      } else {
        this.notify(id);
      }
    });
    this.running.set(id, work);
    this.notify(id);
    return work;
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
          this.retrying.delete(id);
        } catch (error) {
          this.failed.add(id);
          this.screen?.onError(id, error);
          retry = this.deps.shouldRetry?.(error) ?? true;
          break;
        }
      }
    })().finally(() => {
      this.running.delete(id);
      // Retry only while a screen shows the Test, so a closed screen never keeps
      // sending (and never overwrites the answer of the screen that replaced it).
      if (retry && !this.closed && this.screen && !this.timers.has(id)) {
        this.retrying.add(id);
        this.schedule(id, this.deps.retryMs ?? DRAFT_RETRY_MS);
      } else {
        if (!retry) this.retrying.delete(id);
        this.notify(id);
      }
    });
    this.running.set(id, work);
    this.notify(id);
    return work;
  }

  private notify(id: string): void {
    this.writeBackup();
    if (!this.isPending(id)) {
      this.failed.delete(id);
      this.retrying.delete(id);
    }
    const state: DraftState = !this.isPending(id)
      ? 'idle'
      : this.failed.has(id)
        ? this.retrying.has(id) && this.timers.has(id)
          ? 'retrying'
          : this.running.has(id)
            ? 'saving'
            : 'failed'
        : 'saving';
    this.screen?.onStateChange(id, state);
  }

  private writeBackup(): void {
    const storage = this.deps.storage;
    if (!storage || this.closed) return;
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

/** One saver per Test session in this tab. */
const registry = new Map<string, DraftSaver>();

/**
 * The saver for a Test session: the live one if a previous screen left it (its
 * unsaved values included), otherwise a new one made by `create`.
 */
export function draftSaverFor(sessionId: string, create: () => DraftSaver): DraftSaver {
  const existing = registry.get(sessionId);
  if (existing && !existing.isClosed) return existing;
  const saver = create();
  registry.set(sessionId, saver);
  return saver;
}

/** The Test is closed (submitted or graded): stop and forget its saver, if any. */
export function closeDraftSaver(sessionId: string): void {
  registry.get(sessionId)?.close();
}
