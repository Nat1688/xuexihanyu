/**
 * M7 — Test screen (Vietnamese UI).
 *
 * All questions are shown at once. Every change is saved as a server-side draft
 * (see `test-drafts.ts`: ordered per question, typing saved after a short pause),
 * so a reload or another device resumes the same answers. Nothing reveals the
 * key before the whole Test is submitted. Submission uses ONE stable token per
 * Test (kept in sessionStorage), so a retry after a network failure or a
 * reload resumes the same submission instead of being refused.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../api/client';
import { testApi, type TestView } from '../api/study';
import { testError } from './learn-errors';
import {
  closeDraftSaver,
  DraftSaver,
  draftClock,
  draftSaverFor,
  restorableDrafts,
  sameDraft,
  type DraftScreen,
  type DraftState,
  type DraftStorage,
  type DraftValue,
} from './test-drafts';
import './study.css';

function newToken(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function submitToken(sessionId: string): string {
  const key = `clp.test.submit.${sessionId}`;
  try {
    const existing = globalThis.sessionStorage?.getItem(key);
    if (existing) return existing;
    const fresh = newToken();
    globalThis.sessionStorage?.setItem(key, fresh);
    return fresh;
  } catch {
    return newToken();
  }
}

/** Mirrors the server's draft limit (TEST_LIMITS.draftMaxLength). */
const TEST_DRAFT_MAX_LENGTH = 500;

function sessionStore(): DraftStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export interface TestSessionProps {
  lessonId: string;
  lessonTitle: string;
  assignmentId?: string | null;
  onExit: () => void;
  onExpired: () => void;
}

export function TestSession({
  lessonId,
  lessonTitle,
  assignmentId,
  onExit,
  onExpired,
}: TestSessionProps) {
  const [test, setTest] = useState<TestView | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, DraftState>>({});
  const [busy, setBusy] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const saver = useRef<DraftSaver | null>(null);
  const testRef = useRef<TestView | null>(null);
  /** Latest handler for a failed draft save (kept in a ref for the saver's callbacks). */
  const onSaveError = useRef<(err: unknown) => void>(() => undefined);
  const reloadRef = useRef<(() => Promise<TestView | null>) | null>(null);
  /** This screen, as the Test's draft saver sees it (one object per mounted screen). */
  const screen = useRef<DraftScreen>({
    onStateChange: (questionId, state) => {
      if (mounted.current) setSaving((s) => ({ ...s, [questionId]: state }));
    },
    onError: (_questionId, err) => onSaveError.current(err),
  });

  const fail = useCallback(
    (err: unknown) => {
      if (!mounted.current) return;
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(testError(err));
    },
    [onExpired],
  );

  /** Show a Test view; `since` is `draftClock()` read before the view was requested. */
  const accept = useCallback((view: TestView, since: number = draftClock()) => {
    testRef.current = view;
    setTest(view);
    const server: Record<string, DraftValue> = Object.fromEntries(
      view.questions.map((q) => [q.questionId, q.draft ?? null]),
    );
    if (view.status !== 'ACTIVE') {
      saver.current = null;
      closeDraftSaver(view.sessionId);
      setSaving({});
      setAnswers(Object.fromEntries(view.questions.map((q) => [q.questionId, q.draft ?? ''])));
      return;
    }
    if (saver.current && saver.current.sessionId !== view.sessionId) {
      saver.current.detach(screen.current);
      saver.current = null;
    }
    let restored: Record<string, DraftValue> = {};
    let created = false;
    const drafts = draftSaverFor(view.sessionId, () => {
      created = true;
      // A new saver: unsaved input from before a reload is restored from the local copy.
      const storage = sessionStore();
      restored = restorableDrafts(storage, view.sessionId, server);
      return new DraftSaver(
        {
          sessionId: view.sessionId,
          storage,
          send: (questionId, value, keepalive) =>
            testApi.draft(view.sessionId, questionId, value, keepalive),
          // Network and server errors are retried; a refused or closed draft is not.
          shouldRetry: (err) => !(err instanceof ApiError) || err.status >= 500,
        },
        server,
      );
    });
    saver.current = drafts;
    // A saver kept from an earlier screen: questions with nothing pending take the
    // server's draft (it may have changed on another device meanwhile).
    if (!created) drafts.syncServer(server, since);
    // What the student entered wins over the server copy: the saver's values (kept
    // across a second start or a reopened screen), then anything restored.
    const current = { ...drafts.currentValues(), ...restored };
    setAnswers(
      Object.fromEntries(
        view.questions.map((q) => [
          q.questionId,
          (q.questionId in current ? current[q.questionId] : q.draft) ?? '',
        ]),
      ),
    );
    drafts.attach(screen.current);
    for (const [questionId, value] of Object.entries(restored))
      drafts.change(questionId, value ?? '', true);
  }, []);

  useEffect(() => {
    mounted.current = true;
    const me = screen.current;
    (async () => {
      try {
        const since = draftClock();
        const view = await testApi.start(lessonId, assignmentId ?? null);
        if (mounted.current) accept(view, since);
      } catch (err) {
        fail(err);
      } finally {
        if (mounted.current) setBusy(false);
      }
    })();
    return () => {
      mounted.current = false;
      // Leaving the screen: send what is still unsaved. The saver stays the Test's
      // only saver, so a reopened screen takes it over instead of racing it.
      const leaving = saver.current;
      saver.current = null;
      leaving?.detach(me);
      void leaving?.flush();
    };
  }, [lessonId, assignmentId, accept, fail]);

  useEffect(() => {
    const onHide = () => saver.current?.flushOnUnload();
    // Back from the back/forward cache: continue saving what is still pending.
    const onShow = (event: Event) => {
      if (!(event as PageTransitionEvent).persisted) return;
      saver.current?.attach(screen.current);
      // The page may have sat in the cache while another device changed answers.
      void reloadRef.current?.();
    };
    globalThis.addEventListener?.('pagehide', onHide);
    globalThis.addEventListener?.('pageshow', onShow);
    return () => {
      globalThis.removeEventListener?.('pagehide', onHide);
      globalThis.removeEventListener?.('pageshow', onShow);
    };
  }, []);

  /** The Test was closed elsewhere (submitted, or time ran out): show its current state. */
  async function refreshAfterClose(err: unknown): Promise<boolean> {
    const current = testRef.current;
    if (!current || !(err instanceof ApiError) || (err.status !== 409 && err.status !== 410))
      return false;
    try {
      const since = draftClock();
      const view = await testApi.get(current.sessionId);
      if (mounted.current) {
        accept(view, since);
        setConfirming(false);
      }
    } catch {
      return false;
    }
    if (mounted.current) setError(testError(err));
    return true;
  }

  /** Re-read the Test from the server: answers changed elsewhere replace stale ones. */
  async function reload(): Promise<TestView | null> {
    const current = testRef.current;
    if (!current) return null;
    const since = draftClock();
    const view = await testApi.get(current.sessionId);
    if (mounted.current) accept(view, since);
    return view;
  }
  reloadRef.current = () =>
    reload().catch((err: unknown) => {
      void refreshAfterClose(err).then((handled) => {
        if (!handled) fail(err);
      });
      return null;
    });

  /**
   * Before asking to confirm: save everything, then show what the server holds, so
   * the answers (and the unanswered count) on screen are the ones that will be graded.
   */
  async function openConfirm() {
    if (!test || busy) return;
    setBusy(true);
    setError(null);
    try {
      await saver.current?.flush();
      const view = await reload();
      if (mounted.current && view?.status === 'ACTIVE') setConfirming(true);
    } catch (err) {
      if (!(await refreshAfterClose(err))) fail(err);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  onSaveError.current = (err: unknown) => {
    void refreshAfterClose(err).then((handled) => {
      if (!handled) fail(err);
    });
  };

  /** Record an answer; a choice is saved now, typing after a short pause. */
  function change(questionId: string, value: string, immediate: boolean) {
    if (!test || test.status !== 'ACTIVE') return;
    setAnswers((a) => ({ ...a, [questionId]: value }));
    setError(null);
    saver.current?.change(questionId, value, immediate);
  }

  async function submit() {
    if (!test || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Every answer must be on the server before grading starts.
      const drafts = saver.current;
      if (drafts) {
        await drafts.flush();
        if (drafts.hasPending()) {
          if (mounted.current)
            setError('Chưa lưu được một số câu trả lời. Kiểm tra kết nối rồi thử lại.');
          return;
        }
      }
      const view = await testApi.submit(test.sessionId, submitToken(test.sessionId));
      if (mounted.current) {
        accept(view);
        setConfirming(false);
      }
    } catch (err) {
      if (!(await refreshAfterClose(err))) fail(err);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const unanswered = test ? test.questions.filter((q) => !answers[q.questionId]?.trim()).length : 0;
  const pendingSave = Object.values(saving).some((s) => s === 'saving');
  const retryingSave = Object.values(saving).some((s) => s === 'retrying');
  const failedSave = Object.values(saving).some((s) => s === 'failed');

  return (
    <section className="tw-panel learn" aria-busy={busy} aria-label="Bài kiểm tra">
      <header className="learn__header">
        <div>
          <p className="clp-muted">Bài kiểm tra{assignmentId ? ' · Bài được giao' : ''}</p>
          <h2>{lessonTitle}</h2>
        </div>
        <button type="button" className="clp-button clp-button--secondary" onClick={onExit}>
          ← Quay lại
        </button>
      </header>
      {error ? (
        <p className="clp-error" role="alert">
          {error}
        </p>
      ) : null}
      {busy && !test ? <p role="status">Đang chuẩn bị bài kiểm tra…</p> : null}

      {test && test.result ? (
        <div className="test__result" role="status">
          <h3>Kết quả</h3>
          <p className="test__score">
            Điểm: {test.result.score.points}/{test.result.score.maxPoints}
            {test.result.score.percent !== null ? ` (${test.result.score.percent}%)` : ''}
          </p>
          <p className="clp-muted">
            Đúng {test.result.score.correct}/{test.result.score.totalQuestions} câu · Đã trả lời{' '}
            {test.result.score.answered} câu. Câu bỏ trống được tính là sai.
          </p>
          <ol className="test__list">
            {test.result.questions.map((q) => (
              <li key={q.questionId} className={q.correct ? 'test__item--ok' : 'test__item--wrong'}>
                <p lang="zh">{q.prompt}</p>
                <p>
                  {q.feedback === 'UNANSWERED' ? 'Bỏ trống' : `Bạn trả lời: ${q.submitted}`} ·{' '}
                  {q.correct ? 'Đúng' : 'Sai'}
                </p>
                {!q.correct ? (
                  <p>
                    Đáp án: <strong lang="zh">{q.expected}</strong>
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
          <button type="button" className="clp-button" onClick={onExit}>
            Xong
          </button>
        </div>
      ) : null}

      {test && !test.result && test.status !== 'ACTIVE' ? (
        <div role="status">
          <p>Bài đang được chấm. Bấm “Thử lại” để hoàn tất.</p>
          <button
            type="button"
            className="clp-button"
            disabled={busy}
            onClick={() => void submit()}
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {test && test.status === 'ACTIVE' ? (
        <>
          <p className="clp-muted">
            {test.questions.length} câu · Câu trả lời được lưu tự động. Đáp án chỉ hiển thị sau khi
            nộp bài.
          </p>
          <p className="clp-muted" role="status" aria-live="polite">
            {failedSave
              ? 'Chưa lưu được một số câu trả lời. Hãy sửa lại câu đó rồi thử lại.'
              : retryingSave
                ? 'Chưa lưu được một số câu trả lời. Đang thử lại…'
                : pendingSave
                  ? 'Đang lưu câu trả lời…'
                  : 'Đã lưu mọi câu trả lời.'}
          </p>
          <ol className="test__list">
            {test.questions.map((q) => (
              <li key={q.questionId} className="test__question">
                <p className="learn__format">
                  Câu {q.position + 1}.{' '}
                  {q.format === 'TYPING'
                    ? q.mode === 'ZH_TO_PINYIN'
                      ? 'Gõ pinyin (có thanh điệu, ví dụ nǐ hǎo hoặc ni3 hao3)'
                      : 'Gõ chữ Hán cho nghĩa sau'
                    : 'Chọn nghĩa tiếng Việt đúng'}
                </p>
                <p
                  className="learn__prompt"
                  lang={q.format === 'TYPING' && q.mode !== 'ZH_TO_PINYIN' ? 'vi' : 'zh'}
                >
                  {q.prompt}
                </p>
                {q.format !== 'TYPING' && q.options ? (
                  <div
                    className="learn__options"
                    role="radiogroup"
                    aria-label={`Lựa chọn câu ${q.position + 1}`}
                  >
                    {q.options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={sameDraft(answers[q.questionId] ?? null, option)}
                        className={
                          'clp-button clp-button--secondary learn__option' +
                          (sameDraft(answers[q.questionId] ?? null, option)
                            ? ' test__option--chosen'
                            : '')
                        }
                        disabled={busy}
                        onClick={() => change(q.questionId, option, true)}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                ) : (
                  <label className="clp-field">
                    <span>Câu trả lời câu {q.position + 1}</span>
                    <input
                      className="clp-input"
                      lang="zh"
                      autoComplete="off"
                      maxLength={TEST_DRAFT_MAX_LENGTH}
                      value={answers[q.questionId] ?? ''}
                      disabled={busy}
                      onChange={(event) => change(q.questionId, event.target.value, false)}
                      onBlur={(event) => change(q.questionId, event.target.value, true)}
                    />
                  </label>
                )}
                {saving[q.questionId] === 'saving' ? (
                  <p className="clp-muted">Đang lưu…</p>
                ) : saving[q.questionId] === 'failed' || saving[q.questionId] === 'retrying' ? (
                  <p className="clp-error">Chưa lưu được câu này.</p>
                ) : null}
              </li>
            ))}
          </ol>
          {confirming ? (
            <div className="test__confirm" role="alertdialog" aria-label="Xác nhận nộp bài">
              <p>
                {unanswered
                  ? `Còn ${unanswered} câu chưa trả lời. Câu bỏ trống được tính là sai.`
                  : 'Bạn đã trả lời tất cả các câu.'}{' '}
                Sau khi nộp, bạn không thể sửa bài.
              </p>
              <button
                type="button"
                className="clp-button"
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? 'Đang nộp…' : 'Nộp bài'}
              </button>
              <button
                type="button"
                className="clp-button clp-button--secondary"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Tiếp tục làm
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="clp-button"
              disabled={busy}
              onClick={() => void openConfirm()}
            >
              Nộp bài kiểm tra
            </button>
          )}
        </>
      ) : null}
    </section>
  );
}
