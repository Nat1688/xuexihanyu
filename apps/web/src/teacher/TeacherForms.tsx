import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import {
  teacherApi,
  type AssignmentActivity,
  type TeacherClass,
  type TestSettings,
} from '../api/teacher';
import { teacherError } from './model';
import { ResourceView } from './TeacherViews';
import { useResource } from './useResource';

class BatchAssignmentError extends Error {}

/** No automatic mutation retries: a network failure may happen after commit. */
function useMutation(onExpired: () => void, onBusyChange?: (busy: boolean) => void) {
  const active = useRef(true);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function run(operation: () => Promise<unknown>, done: () => void) {
    if (lock.current) return;
    lock.current = true;
    onBusyChange?.(true);
    setBusy(true);
    setError(null);
    try {
      await operation();
      if (active.current) done();
    } catch (failure) {
      if (!active.current) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else
        setError(failure instanceof BatchAssignmentError ? failure.message : teacherError(failure));
    } finally {
      lock.current = false;
      onBusyChange?.(false);
      if (active.current) setBusy(false);
    }
  }
  return { busy, error, run };
}

export function CreateClassForm({
  onExpired,
  onSaved,
  onCancel,
  onBusyChange,
  initialClass,
}: {
  initialClass?: TeacherClass;
  onExpired: () => void;
  onSaved: (saved?: TeacherClass) => void;
  onCancel: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [title, setTitle] = useState(initialClass?.title || '');
  const [term, setTerm] = useState(initialClass?.term || '');
  const mutation = useMutation(onExpired, onBusyChange);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    void mutation.run(
      () =>
        initialClass
          ? teacherApi.editClass(initialClass.classId, title.trim(), term.trim() || null)
          : teacherApi.createClass(title.trim(), term.trim() || null),
      () =>
        onSaved(
          initialClass
            ? { ...initialClass, title: title.trim(), term: term.trim() || null }
            : undefined,
        ),
    );
  }
  return (
    <form onSubmit={submit} className="tw-panel" aria-label="Tạo lớp">
      <h2>{initialClass ? 'Chỉnh sửa lớp học' : 'Tạo không gian học tập mới'}</h2>
      <fieldset disabled={mutation.busy} className="tw-fieldset">
        <div className="clp-field">
          <label htmlFor="class-title">Tên lớp</label>
          <input
            className="clp-input"
            id="class-title"
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Ví dụ: Tiếng Trung cơ bản"
          />
        </div>
        <div className="clp-field">
          <label htmlFor="class-term">Học kỳ (không bắt buộc)</label>
          <input
            className="clp-input"
            id="class-term"
            maxLength={40}
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Ví dụ: Học kỳ thu 2026"
          />
        </div>
        {mutation.error ? (
          <p className="clp-error" role="alert">
            {mutation.error} Nếu lớp đã được tạo, lớp sẽ xuất hiện khi tải lại trang tổng quan. Hãy
            kiểm tra trước khi gửi lại.
          </p>
        ) : null}
        <div className="clp-actions">
          <button className="clp-button" disabled={!title.trim() || mutation.busy}>
            {mutation.busy ? 'Đang lưu…' : initialClass ? 'Lưu lớp học' : 'Tạo lớp'}
          </button>
          <button className="clp-button clp-button--secondary" type="button" onClick={onCancel}>
            Hủy
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function AssignmentForm({
  classId,
  studentId,
  onSaved,
  onExpired,
  onBusyChange,
  onAuthor,
}: {
  classId: string;
  studentId: string | string[];
  onAuthor?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onSaved: () => void;
  onExpired: () => void;
}) {
  const [assignBusy, setAssignBusy] = useState(false);
  const busyChanged = useCallback(
    (busy: boolean) => {
      setAssignBusy(busy);
      onBusyChange?.(busy);
    },
    [onBusyChange],
  );
  const courses = useResource(teacherApi.courses, onExpired);
  const [courseId, setCourseId] = useState('');
  return (
    <fieldset className="tw-panel" disabled={assignBusy} aria-busy={assignBusy}>
      <h2>Giao bài học</h2>
      {onAuthor ? (
        <p>
          Chưa có bài học?{' '}
          <button type="button" className="clp-button clp-button--secondary" onClick={onAuthor}>
            Soạn và xuất bản bài học
          </button>
        </p>
      ) : null}
      {Array.isArray(studentId) ? (
        <p>Giao cho {studentId.length} học viên đang hiển thị. Bài đã giao giữ nguyên hạn nộp.</p>
      ) : null}
      <p className="clp-muted">Chọn nội dung đã xuất bản và đặt hạn nộp theo giờ Việt Nam.</p>
      <ResourceView state={courses.state} retry={courses.refresh}>
        {(rows) => (
          <>
            {rows.length ? (
              <div className="clp-field">
                <label htmlFor="assign-course">Khóa học</label>
                <select
                  className="clp-input"
                  id="assign-course"
                  value={courseId}
                  onChange={(event) => setCourseId(event.target.value)}
                >
                  <option value="">Chọn khóa học</option>
                  {rows.map((row) => (
                    <option key={row.publicId} value={row.publicId}>
                      {row.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p>Chưa có khóa học có thể truy cập.</p>
            )}
            {courseId ? (
              <UnitPicker
                key={courseId}
                courseId={courseId}
                classId={classId}
                studentId={studentId}
                onSaved={onSaved}
                onExpired={onExpired}
                onAuthor={onAuthor}
                onBusyChange={busyChanged}
              />
            ) : null}
          </>
        )}
      </ResourceView>
    </fieldset>
  );
}

function UnitPicker({
  courseId,
  ...props
}: {
  courseId: string;
  classId: string;
  studentId: string | string[];
  onAuthor?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onSaved: () => void;
  onExpired: () => void;
}) {
  const load = useCallback(() => teacherApi.units(courseId), [courseId]);
  const units = useResource(load, props.onExpired);
  const [unitId, setUnitId] = useState('');
  return (
    <ResourceView state={units.state} retry={units.refresh}>
      {(rows) => (
        <>
          {rows.length ? (
            <div className="clp-field">
              <label htmlFor="assign-unit">Chương</label>
              <select
                className="clp-input"
                id="assign-unit"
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
            </div>
          ) : (
            <p>Chưa có chương có thể truy cập trong khóa học này.</p>
          )}
          {unitId ? <LessonPicker key={unitId} unitId={unitId} {...props} /> : null}
        </>
      )}
    </ResourceView>
  );
}

function LessonPicker({
  unitId,
  classId,
  studentId,
  onSaved,
  onExpired,
  onBusyChange,
  onAuthor,
}: {
  unitId: string;
  classId: string;
  studentId: string | string[];
  onAuthor?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onSaved: () => void;
  onExpired: () => void;
}) {
  const load = useCallback(() => teacherApi.lessons(unitId), [unitId]);
  const lessons = useResource(load, onExpired);
  const [lessonId, setLessonId] = useState('');
  const [due, setDue] = useState('');
  const [activity, setActivity] = useState<AssignmentActivity>('LESSON');
  const [repeat, setRepeat] = useState(false);
  const [testSettings, setTestSettings] = useState<TestSettings>({
    questionCount: 20,
    formats: ['MULTIPLE_CHOICE', 'TYPING'],
    typingMode: 'VI_TO_ZH',
    script: 'SIMPLIFIED_ONLY',
  });
  const testConfig = activity === 'TEST' ? testSettings : undefined;
  const mutation = useMutation(onExpired, onBusyChange);
  return (
    <ResourceView state={lessons.state} retry={lessons.refresh}>
      {(rows) => {
        const published = rows.filter((row) => row.visibility === 'PUBLISHED');
        if (!published.length)
          return (
            <div role="status">
              <p>
                Chưa có bài học đã xuất bản trong chương này. Cần soạn và xuất bản bài học trước khi
                giao.
              </p>
              {onAuthor ? (
                <button type="button" className="clp-button" onClick={onAuthor}>
                  Soạn bài học →
                </button>
              ) : null}
            </div>
          );
        return (
          <form
            aria-label="Giao bài học"
            onSubmit={(event) => {
              event.preventDefault();
              if (!published.some((row) => row.publicId === lessonId)) return;
              const instant = due ? new Date(`${due}:00+07:00`) : null;
              if (instant && Number.isNaN(instant.getTime())) return;
              const dueAt = instant?.toISOString() ?? null;
              void mutation.run(
                () =>
                  activity !== 'LESSON' && Array.isArray(studentId)
                    ? teacherApi.bulkAssign(classId, {
                        lessonId,
                        dueAt,
                        activity,
                        repeat,
                        testConfig,
                        studentIds: studentId,
                      })
                    : Array.isArray(studentId)
                      ? assignClass(classId, studentId, lessonId, dueAt)
                      : teacherApi.assign(classId, studentId, lessonId, dueAt, {
                          activity,
                          repeat,
                          testConfig,
                        }),
                onSaved,
              );
            }}
          >
            <fieldset disabled={mutation.busy} className="tw-fieldset">
              <div className="clp-field">
                <label htmlFor="assign-lesson">Bài học đã xuất bản</label>
                <select
                  id="assign-lesson"
                  className="clp-input"
                  required
                  value={lessonId}
                  onChange={(event) => setLessonId(event.target.value)}
                >
                  <option value="">Chọn bài học</option>
                  {published.map((row) => (
                    <option key={row.publicId} value={row.publicId}>
                      {row.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="clp-field">
                <label htmlFor="assign-activity">Hoạt động</label>
                <select
                  id="assign-activity"
                  className="clp-input"
                  value={activity}
                  onChange={(event) => {
                    setActivity(event.target.value as AssignmentActivity);
                    setRepeat(false);
                  }}
                >
                  <option value="LESSON">Luyện tập (hoàn thành khi trả lời đúng mỗi mục)</option>
                  <option value="LEARN">
                    Học thích ứng Learn (hoàn thành khi xong một phiên Learn)
                  </option>
                  <option value="TEST">Bài kiểm tra (hoàn thành khi nộp bài; có điểm)</option>
                </select>
              </div>
              {activity === 'TEST' ? (
                <fieldset className="tw-fieldset" aria-label="Cấu hình bài kiểm tra">
                  <div className="clp-field">
                    <label htmlFor="test-count">Số câu (tối đa 50)</label>
                    <input
                      id="test-count"
                      className="clp-input"
                      type="number"
                      min={1}
                      max={50}
                      value={testSettings.questionCount}
                      onChange={(event) =>
                        setTestSettings((s) => ({
                          ...s,
                          questionCount: Math.max(1, Math.min(50, Number(event.target.value) || 1)),
                        }))
                      }
                    />
                  </div>
                  <div className="clp-field">
                    <label htmlFor="test-formats">Dạng câu hỏi</label>
                    <select
                      id="test-formats"
                      className="clp-input"
                      value={testSettings.formats.join(',')}
                      onChange={(event) =>
                        setTestSettings((s) => ({
                          ...s,
                          formats: event.target.value.split(',') as TestSettings['formats'],
                        }))
                      }
                    >
                      <option value="MULTIPLE_CHOICE,TYPING">Trắc nghiệm và gõ đáp án</option>
                      <option value="MULTIPLE_CHOICE">Chỉ trắc nghiệm</option>
                      <option value="TYPING">Chỉ gõ đáp án</option>
                    </select>
                  </div>
                  {testSettings.formats.includes('TYPING') ? (
                    <div className="clp-field">
                      <label htmlFor="test-typing">Câu gõ đáp án</label>
                      <select
                        id="test-typing"
                        className="clp-input"
                        value={testSettings.typingMode}
                        onChange={(event) =>
                          setTestSettings((s) => ({
                            ...s,
                            typingMode: event.target.value as TestSettings['typingMode'],
                          }))
                        }
                      >
                        <option value="VI_TO_ZH">Gõ chữ Hán theo nghĩa tiếng Việt</option>
                        <option value="ZH_TO_PINYIN">Gõ pinyin có thanh điệu</option>
                      </select>
                    </div>
                  ) : null}
                  <label className="clp-field">
                    <span>
                      <input
                        type="checkbox"
                        checked={testSettings.script === 'ACCEPT_TRADITIONAL'}
                        onChange={(event) =>
                          setTestSettings((s) => ({
                            ...s,
                            script: event.target.checked ? 'ACCEPT_TRADITIONAL' : 'SIMPLIFIED_ONLY',
                          }))
                        }
                      />{' '}
                      Chấp nhận chữ phồn thể (khi mục từ có dạng phồn thể)
                    </span>
                  </label>
                </fieldset>
              ) : null}
              {activity !== 'LESSON' ? (
                <label className="clp-field">
                  <span>
                    <input
                      type="checkbox"
                      checked={repeat}
                      onChange={(event) => setRepeat(event.target.checked)}
                    />{' '}
                    Giao lại thành lần mới nếu học viên đã có bài này
                  </span>
                </label>
              ) : null}
              <div className="clp-field">
                <label htmlFor="assign-due">Hạn nộp (không bắt buộc, giờ Việt Nam, UTC+7)</label>
                <input
                  id="assign-due"
                  className="clp-input"
                  type="datetime-local"
                  value={due}
                  onChange={(event) => setDue(event.target.value)}
                />
              </div>
              {mutation.error ? (
                <p className="clp-error" role="alert">
                  {mutation.error}
                </p>
              ) : null}
              <button className="clp-button" disabled={!lessonId || mutation.busy}>
                {mutation.busy ? 'Đang giao bài…' : 'Giao bài học'}
              </button>
            </fieldset>
          </form>
        );
      }}
    </ResourceView>
  );
}

async function assignClass(
  classId: string,
  studentIds: string[],
  lessonId: string,
  dueAt: string | null,
) {
  let failed = 0,
    succeeded = 0,
    existing = 0;
  for (const id of studentIds) {
    try {
      await teacherApi.assign(classId, id, lessonId, dueAt);
      succeeded++;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      if (error instanceof ApiError && error.status === 409) existing++;
      else failed++;
    }
  }
  if (failed)
    throw new BatchAssignmentError(
      `Đã giao: ${succeeded}. Đã có bài: ${existing}. Chưa giao được: ${failed}. Mở hồ sơ học viên để kiểm tra trước khi thử lại; bài đã có giữ nguyên hạn nộp.`,
    );
}
