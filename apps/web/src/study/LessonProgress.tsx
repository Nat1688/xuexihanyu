/**
 * M8 — the student's own lesson progress (Vietnamese UI): mastery per item,
 * finalized Test scores and completed Learn sessions.
 */
import { useEffect, useState } from 'react';

import { ApiError } from '../api/client';
import { progressApi, type LessonProgress as Progress } from '../api/study';

const STATE_LABEL: Record<Progress['items'][number]['state'], string> = {
  NEW: 'Mới',
  LEARNING: 'Đang học',
  FAMILIAR: 'Quen',
  MASTERED: 'Thành thạo',
};

export function LessonProgressView({
  lessonId,
  lessonTitle,
  onExit,
  onExpired,
}: {
  lessonId: string;
  lessonTitle: string;
  onExit: () => void;
  onExpired: () => void;
}) {
  const [data, setData] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    progressApi.lesson(lessonId).then(
      (value) => active && setData(value),
      (err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) onExpired();
        else setError('Không thể tải tiến độ bài học. Hãy thử lại.');
      },
    );
    return () => {
      active = false;
    };
  }, [lessonId, onExpired]);
  return (
    <section className="tw-panel" aria-label="Tiến độ bài học">
      <header className="learn__header">
        <div>
          <p className="clp-muted">Tiến độ bài học</p>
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
      {!data && !error ? <p role="status">Đang tải tiến độ…</p> : null}
      {data ? (
        <>
          <p>
            Thành thạo {data.summary.MASTERED} · Quen {data.summary.FAMILIAR} · Đang học{' '}
            {data.summary.LEARNING} · Mới {data.summary.NEW} · Đã hoàn thành {data.learnCompleted}{' '}
            phiên Learn
          </p>
          <ul className="test__list">
            {data.items.map((item) => (
              <li key={item.itemId}>
                <span lang="zh">{item.simplified}</span>
                {item.pinyin ? ` · ${item.pinyin}` : ''} · {item.meaning} —{' '}
                <strong>{STATE_LABEL[item.state]}</strong>
              </li>
            ))}
          </ul>
          <h3>Bài kiểm tra đã nộp</h3>
          {data.tests.length ? (
            <ul>
              {data.tests.map((t) => (
                <li key={t.sessionId}>
                  Đúng {t.correct}/{t.total}
                  {t.percent !== null ? ` (${t.percent}%)` : ''} ·{' '}
                  {new Date(t.finalizedAt).toLocaleString('vi-VN', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                  })}
                </li>
              ))}
            </ul>
          ) : (
            <p>Chưa có bài kiểm tra nào.</p>
          )}
        </>
      ) : null}
    </section>
  );
}
