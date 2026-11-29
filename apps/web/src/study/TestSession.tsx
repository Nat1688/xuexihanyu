/**
 * M7 — Test screen (Vietnamese UI).
 *
 * All questions are shown at once. Every change is saved as a server-side draft,
 * so a reload or another device resumes the same answers. Nothing reveals the
 * key before the whole Test is submitted. Submission uses ONE stable token per
 * Test (kept in sessionStorage), so a retry after a network failure or a
 * reload resumes the same submission instead of being refused.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../api/client';
import { testApi, type TestView } from '../api/study';
import { testError } from './learn-errors';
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
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const fail = useCallback(
    (err: unknown) => {
      if (!mounted.current) return;
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(testError(err));
    },
    [onExpired],
  );

  const accept = useCallback((view: TestView) => {
    setTest(view);
    setAnswers(Object.fromEntries(view.questions.map((q) => [q.questionId, q.draft ?? ''])));
  }, []);

  useEffect(() => {
    mounted.current = true;
    (async () => {
      try {
        const view = await testApi.start(lessonId, assignmentId ?? null);
        if (mounted.current) accept(view);
      } catch (err) {
        fail(err);
      } finally {
        if (mounted.current) setBusy(false);
      }
    })();
    return () => {
      mounted.current = false;
    };
  }, [lessonId, assignmentId, accept, fail]);

  /** The Test was closed elsewhere (submitted, or time ran out): show its current state. */
  async function refreshAfterClose(err: unknown): Promise<boolean> {
    if (!test || !(err instanceof ApiError) || (err.status !== 409 && err.status !== 410))
      return false;
    try {
      const view = await testApi.get(test.sessionId);
      if (mounted.current) {
        accept(view);
        setConfirming(false);
      }
    } catch {
      return false;
    }
    if (mounted.current) setError(testError(err));
    return true;
  }

  async function save(questionId: string, value: string) {
    if (!test || test.status !== 'ACTIVE') return;
    setSaving((s) => ({ ...s, [questionId]: true }));
    setError(null);
    try {
      await testApi.draft(test.sessionId, questionId, value.trim() ? value : null);
    } catch (err) {
      if (!(await refreshAfterClose(err))) fail(err);
    } finally {
      if (mounted.current) setSaving((s) => ({ ...s, [questionId]: false }));
    }
  }

  async function submit() {
    if (!test || busy) return;
    setBusy(true);
    setError(null);
    try {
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
  const pendingSave = Object.values(saving).some(Boolean);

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
                        aria-checked={answers[q.questionId] === option}
                        className={
                          'clp-button clp-button--secondary learn__option' +
                          (answers[q.questionId] === option ? ' test__option--chosen' : '')
                        }
                        disabled={busy}
                        onClick={() => {
                          setAnswers((a) => ({ ...a, [q.questionId]: option }));
                          void save(q.questionId, option);
                        }}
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
                      value={answers[q.questionId] ?? ''}
                      disabled={busy}
                      onChange={(event) =>
                        setAnswers((a) => ({ ...a, [q.questionId]: event.target.value }))
                      }
                      onBlur={(event) => void save(q.questionId, event.target.value)}
                    />
                  </label>
                )}
                {saving[q.questionId] ? <p className="clp-muted">Đang lưu…</p> : null}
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
                disabled={busy || pendingSave}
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
              onClick={() => setConfirming(true)}
            >
              Nộp bài kiểm tra
            </button>
          )}
        </>
      ) : null}
    </section>
  );
}
