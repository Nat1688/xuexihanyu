/**
 * M8 — teacher lesson report and targeted review (Vietnamese UI).
 *
 * The report keeps four ideas apart:
 *   - "Mức thành thạo" (derived mastery);
 *   - "Learn" (completion per assignment);
 *   - "Điểm kiểm tra" (finalized Tests);
 *   - "Độ chính xác" (raw answers).
 * Weak items are pre-selected. The teacher can assign a targeted Learn or Test
 * on exactly those items to the whole class (a new round when one already exists).
 */
import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../api/client';
import { teacherApi, type LessonReport as Report } from '../api/teacher';
import { teacherError } from './model';
import { ResourceView } from './TeacherViews';
import { useResource } from './useResource';

const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

function LessonPicker({
  onExpired,
  onPick,
}: {
  onExpired: () => void;
  onPick: (id: string, title: string) => void;
}) {
  const courses = useResource(teacherApi.courses, onExpired);
  const [courseId, setCourseId] = useState('');
  const [unitId, setUnitId] = useState('');
  const loadUnits = useCallback(
    () => (courseId ? teacherApi.units(courseId) : Promise.resolve([])),
    [courseId],
  );
  const loadLessons = useCallback(
    () => (unitId ? teacherApi.lessons(unitId) : Promise.resolve([])),
    [unitId],
  );
  const units = useResource(loadUnits, onExpired);
  const lessons = useResource(loadLessons, onExpired);
  return (
    <div className="tw-report-picker">
      <ResourceView state={courses.state} retry={courses.refresh}>
        {(rows) => (
          <label className="clp-field">
            <span>Khóa học</span>
            <select
              className="clp-input"
              value={courseId}
              onChange={(event) => {
                setCourseId(event.target.value);
                setUnitId('');
              }}
            >
              <option value="">Chọn khóa học</option>
              {rows.map((row) => (
                <option key={row.publicId} value={row.publicId}>
                  {row.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </ResourceView>
      {courseId ? (
        <ResourceView state={units.state} retry={units.refresh}>
          {(rows) => (
            <label className="clp-field">
              <span>Chương</span>
              <select
                className="clp-input"
                value={unitId}
                onChange={(event) => setUnitId(event.target.value)}
              >
                <option value="">Chọn chương</option>
                {rows.map((row) => (
                  <option key={row.publicId} value={row.publicId}>
                    {row.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </ResourceView>
      ) : null}
      {unitId ? (
        <ResourceView state={lessons.state} retry={lessons.refresh}>
          {(rows) => (
            <label className="clp-field">
              <span>Bài học</span>
              <select
                className="clp-input"
                defaultValue=""
                onChange={(event) => {
                  const row = rows.find((r) => r.publicId === event.target.value);
                  if (row) onPick(row.publicId, row.title);
                }}
              >
                <option value="">Chọn bài học</option>
                {rows
                  .filter((row) => row.visibility === 'PUBLISHED')
                  .map((row) => (
                    <option key={row.publicId} value={row.publicId}>
                      {row.title}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </ResourceView>
      ) : null}
    </div>
  );
}

export function LessonReportPanel({
  classId,
  onExpired,
  onBusyChange,
}: {
  classId: string;
  onExpired: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [lessonId, setLessonId] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!lessonId) return;
    setBusy(true);
    setError(null);
    try {
      const data = await teacherApi.lessonReport(classId, lessonId);
      setReport(data);
      setSelected(new Set(data.items.filter((i) => i.weak).map((i) => i.itemId)));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(teacherError(err));
    } finally {
      setBusy(false);
    }
  }, [classId, lessonId, onExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remediate(activity: 'LEARN' | 'TEST') {
    if (!report || !selected.size || busy) return;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    setNotice(null);
    try {
      const result = await teacherApi.bulkAssign(classId, {
        lessonId: report.lesson.id,
        dueAt: null,
        activity,
        repeat: true,
        focusItemIds: [...selected],
        ...(activity === 'TEST'
          ? {
              testConfig: {
                questionCount: Math.min(50, selected.size),
                formats: ['MULTIPLE_CHOICE', 'TYPING'],
                typingMode: 'VI_TO_ZH',
                script: 'SIMPLIFIED_ONLY',
              },
            }
          : {}),
      });
      setNotice(
        `Đã giao ${activity === 'LEARN' ? 'ôn tập Learn' : 'kiểm tra lại'} ${selected.size} mục cho ${result.created.length} học viên.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(teacherError(err));
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <section className="tw-panel" aria-label="Báo cáo bài học" aria-busy={busy}>
      <h2>Báo cáo bài học</h2>
      <p className="clp-muted">
        Xem mức thành thạo, Learn và điểm kiểm tra của cả lớp theo từng mục từ, rồi giao ôn tập đúng
        các mục còn yếu.
      </p>
      <LessonPicker
        onExpired={onExpired}
        onPick={(id) => {
          setReport(null);
          setNotice(null);
          setLessonId(id);
        }}
      />
      {error ? (
        <p className="clp-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="tw-notice" role="status">
          {notice}
        </p>
      ) : null}
      {busy && !report ? <p role="status">Đang tải báo cáo…</p> : null}
      {report ? (
        <>
          <h3>{report.lesson.title}</h3>
          {report.truncated ? (
            <p role="note" className="clp-muted">
              Lớp có hơn {report.rosterSize} học viên. Báo cáo chỉ gồm {report.rosterSize} học viên
              ghi danh sớm nhất.
            </p>
          ) : null}
          <div className="tw-table-wrap">
            <table className="tw-table" aria-label="Học viên">
              <thead>
                <tr>
                  <th scope="col">Học viên</th>
                  <th scope="col">Mức thành thạo</th>
                  <th scope="col">Độ chính xác</th>
                  <th scope="col">Learn</th>
                  <th scope="col">Điểm kiểm tra</th>
                </tr>
              </thead>
              <tbody>
                {report.students.map((s) => (
                  <tr key={s.studentId}>
                    <td className="tw-report-key">{s.login}</td>
                    <td>
                      Thành thạo {s.mastery.MASTERED} · Quen {s.mastery.FAMILIAR} · Đang học{' '}
                      {s.mastery.LEARNING} · Mới {s.mastery.NEW} (/{s.mastery.items})
                    </td>
                    <td>
                      {pct(s.accuracy)} ({s.attempts} lượt)
                    </td>
                    <td>
                      {s.learn.assigned
                        ? `${s.learn.completed}/${s.learn.assigned} hoàn thành`
                        : 'Chưa giao'}
                    </td>
                    <td>
                      {s.test.latest
                        ? `Gần nhất ${s.test.latest.correct}/${s.test.latest.total}${
                            s.test.best !== null ? ` · Cao nhất ${s.test.best}%` : ''
                          }`
                        : s.test.expired
                          ? 'Hết giờ, chưa chấm'
                          : s.test.assigned
                            ? 'Chưa nộp'
                            : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Theo mục từ</h3>
          <p className="clp-muted">
            “Cần ôn”: có từ 3 lượt trả lời trở lên và độ chính xác dưới 70%, hoặc ít nhất một nửa số
            học viên đã học mục này vẫn đang ở mức Mới/Đang học.
          </p>
          <div className="tw-table-wrap">
            <table className="tw-table" aria-label="Mục từ">
              <thead>
                <tr>
                  <th scope="col">Chọn</th>
                  <th scope="col">Mục từ</th>
                  <th scope="col">Độ chính xác</th>
                  <th scope="col">Trong kiểm tra</th>
                  <th scope="col">Đã thuộc (Quen + Thành thạo)</th>
                  <th scope="col">Đánh giá</th>
                </tr>
              </thead>
              <tbody>
                {report.items.map((item) => (
                  <tr key={item.itemId} className={item.weak ? 'tw-row-weak' : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${item.simplified ?? ''}`}
                        checked={selected.has(item.itemId)}
                        onChange={(event) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(item.itemId);
                            else next.delete(item.itemId);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="tw-report-key">
                      <span lang="zh">{item.simplified}</span>{' '}
                      {item.pinyin ? `· ${item.pinyin}` : ''} · {item.meaning}
                    </td>
                    <td>
                      {pct(item.accuracy)} ({item.attempts} lượt)
                    </td>
                    <td>
                      {item.assessmentAttempts
                        ? `${pct(item.assessmentAccuracy)} (${item.assessmentAttempts})`
                        : '—'}
                    </td>
                    <td>
                      {item.mastery.FAMILIAR + item.mastery.MASTERED}/{report.rosterSize}
                    </td>
                    <td>{item.weak ? 'Cần ôn' : item.attempts ? 'Ổn' : 'Chưa có dữ liệu'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="clp-actions">
            <button
              type="button"
              className="clp-button"
              disabled={busy || !selected.size || !report.rosterSize}
              onClick={() => void remediate('LEARN')}
            >
              Giao ôn tập Learn ({selected.size} mục) cho cả lớp
            </button>
            <button
              type="button"
              className="clp-button clp-button--secondary"
              disabled={busy || !selected.size || !report.rosterSize}
              onClick={() => void remediate('TEST')}
            >
              Giao kiểm tra lại ({selected.size} mục)
            </button>
            <button
              type="button"
              className="clp-button clp-button--secondary"
              disabled={busy}
              onClick={() => void load()}
            >
              Tải lại báo cáo
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
