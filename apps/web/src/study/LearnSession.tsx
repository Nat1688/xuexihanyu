/**
 * M6 — Study Workspace: adaptive Learn session (Vietnamese UI).
 *
 * The server drives everything:
 *   - which item and format comes next (recognition first, then typed recall);
 *   - grading;
 *   - progress and completion.
 * The browser only renders the current question and submits the answer with
 * a stable token, so a double click or a retry replays the SAME attempt.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import { ApiError } from '../api/client';
import { learnError } from './learn-errors';
import { studyApi, type StudyAnswer, type StudyQuestion, type StudySession } from '../api/study';
import './study.css';

function newToken(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const END_TEXT: Record<string, string> = {
  COMPLETED: 'Bạn đã thuộc tất cả các mục trong bài. Rất tốt!',
  LIMIT: 'Phiên học đã đạt giới hạn số câu. Hãy nghỉ một chút rồi bắt đầu phiên mới.',
  EXPIRED: 'Phiên học đã hết hạn sau 24 giờ. Hãy bắt đầu phiên mới để tiếp tục.',
  UNAVAILABLE: 'Bài học hiện không còn khả dụng. Hãy liên hệ giáo viên.',
};

export interface LearnSessionProps {
  lessonId: string;
  lessonTitle: string;
  assignmentId?: string | null;
  onExit: () => void;
  onExpired: () => void;
}

export function LearnSession({
  lessonId,
  lessonTitle,
  assignmentId,
  onExit,
  onExpired,
}: LearnSessionProps) {
  const [session, setSession] = useState<StudySession | null>(null);
  const [question, setQuestion] = useState<StudyQuestion | null>(null);
  const [result, setResult] = useState<StudyAnswer | null>(null);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const token = useRef(newToken());
  const mounted = useRef(true);

  const fail = useCallback(
    (err: unknown) => {
      if (!mounted.current) return;
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(learnError(err));
    },
    [onExpired],
  );

  const loadNext = useCallback(async (sessionId: string) => {
    const next = await studyApi.next(sessionId);
    if (!mounted.current) return;
    setSession(next.session);
    setResult(null);
    setAnswer('');
    token.current = newToken();
    setQuestion(next.done ? null : next.question);
  }, []);

  useEffect(() => {
    mounted.current = true;
    (async () => {
      try {
        const started = await studyApi.startLearn(lessonId, assignmentId ?? null);
        if (!mounted.current) return;
        setSession(started);
        if (started.status === 'ACTIVE') await loadNext(started.sessionId);
      } catch (err) {
        fail(err);
      } finally {
        if (mounted.current) setBusy(false);
      }
    })();
    return () => {
      mounted.current = false;
    };
  }, [lessonId, assignmentId, loadNext, fail]);

  async function submit(value: string) {
    if (!session || !question || busy || result) return;
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const graded = await studyApi.answer(
        session.sessionId,
        question.questionId,
        token.current,
        value,
      );
      if (!mounted.current) return;
      setResult(graded);
      setSession(graded.session);
    } catch (err) {
      fail(err);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function next() {
    if (!session || busy) return;
    setBusy(true);
    setError(null);
    try {
      await loadNext(session.sessionId);
    } catch (err) {
      fail(err);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const progress = session?.progress;
  // After the final answer the graded feedback stays visible until "Tiếp tục".
  const finished = session && session.status !== 'ACTIVE';

  return (
    <section className="tw-panel learn" aria-busy={busy} aria-label="Học thích ứng">
      <header className="learn__header">
        <div>
          <p className="clp-muted">Học thích ứng (Learn){assignmentId ? ' · Bài được giao' : ''}</p>
          <h2>{lessonTitle}</h2>
        </div>
        <button type="button" className="clp-button clp-button--secondary" onClick={onExit}>
          ← Quay lại
        </button>
      </header>
      {progress ? (
        <div className="learn__progress">
          <progress max={progress.totalItems || 1} value={progress.doneItems} />
          <p>
            Đã thuộc {progress.doneItems}/{progress.totalItems} mục · Đã trả lời{' '}
            {progress.questionsAnswered} câu
          </p>
        </div>
      ) : null}
      {error ? (
        <p className="clp-error" role="alert">
          {error}
        </p>
      ) : null}
      {busy && !session ? <p role="status">Đang chuẩn bị phiên học…</p> : null}

      {finished && !result ? (
        <div className="learn__done" role="status">
          <h3>{session.endReason === 'COMPLETED' ? 'Hoàn thành!' : 'Phiên học đã kết thúc'}</h3>
          <p>{END_TEXT[session.endReason ?? ''] ?? 'Phiên học đã kết thúc.'}</p>
          <button type="button" className="clp-button" onClick={onExit}>
            Xong
          </button>
        </div>
      ) : null}

      {question && (!finished || result) ? (
        <div className="learn__question">
          <p className="learn__format">
            {question.format === 'TYPING'
              ? 'Gõ chữ Hán cho nghĩa sau'
              : 'Chọn nghĩa tiếng Việt đúng'}
          </p>
          <p className="learn__prompt" lang={question.format === 'TYPING' ? 'vi' : 'zh'}>
            {question.prompt}
          </p>
          {question.format !== 'TYPING' && question.options ? (
            <div className="learn__options" role="group" aria-label="Các lựa chọn">
              {question.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={
                    'clp-button clp-button--secondary learn__option' +
                    (result && option === result.expected ? ' learn__option--expected' : '') +
                    (result && !result.correct && option === result.received
                      ? ' learn__option--wrong'
                      : '')
                  }
                  disabled={busy || Boolean(result)}
                  onClick={() => void submit(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          ) : (
            <form
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                void submit(answer);
              }}
            >
              <label className="clp-field">
                <span>Câu trả lời của bạn</span>
                <input
                  className="clp-input"
                  lang="zh"
                  autoComplete="off"
                  value={answer}
                  disabled={busy || Boolean(result)}
                  onChange={(event) => setAnswer(event.target.value)}
                />
              </label>
              {!result ? (
                <button className="clp-button" disabled={busy || !answer.trim()}>
                  Kiểm tra
                </button>
              ) : null}
            </form>
          )}
          {result ? (
            <div
              className={result.correct ? 'learn__feedback learn__feedback--ok' : 'learn__feedback'}
              role="status"
            >
              <p>
                {result.correct ? 'Chính xác!' : 'Chưa đúng.'} Đáp án:{' '}
                <strong lang="zh">{result.expected}</strong>
              </p>
              {!result.correct ? (
                <p className="clp-muted">Mục này sẽ được hỏi lại sau, bắt đầu từ câu chọn.</p>
              ) : null}
              <button
                type="button"
                className="clp-button"
                disabled={busy}
                onClick={() => void next()}
                autoFocus
              >
                Tiếp tục
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
