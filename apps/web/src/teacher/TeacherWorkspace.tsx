import type { DictionaryMode } from '../dictionary/Dictionary';
import { TeacherDashboard as Dashboard } from './TeacherDashboard';
import { TeacherNavIcon } from './TeacherNavIcon';
import { WorkspaceBrand } from '../WorkspaceBrand';
import { AdmissionReviews } from '../admissions/CourseAdmissions';
import { Curriculum } from '../curriculum/Curriculum';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useWorkspaceMenu } from '../ui/WorkspaceMenu';
import { ApiError, studentApi, type Principal } from '../api/client';
import { teacherApi, type TeacherClass, type RosterStudent } from '../api/teacher';
import { canTeach, teacherError } from './model';
import { useResource } from './useResource';
import { ClassCards, ResourceView, Roster, StudentRecord } from './TeacherViews';
import { AssignmentForm, CreateClassForm } from './TeacherForms';
import './teacher.css';
import { ClassEnrollmentPanel } from '../classrooms/ClassEnrollmentPanel';

type Page =
  | { view: 'dashboard' }
  | { view: 'curriculum' }
  | { view: 'assign' }
  | { view: 'admissions' }
  | { view: 'class'; klass: TeacherClass }
  | {
      view: 'student';
      klass: TeacherClass;
      student: RosterStudent;
    };

export function TeacherWorkspace({
  principal,
  onExpired,
  onBusyChange,
  onTools,
  onDictionary,
  overlay,
  overlayKey = null,
  onCloseOverlay,
}: {
  /** Dictionary or learning tools rendered inside the workspace frame (presentation only). */
  overlay?: ReactNode;
  overlayKey?: string | null;
  onCloseOverlay?: () => void;
  onDictionary?: (mode: DictionaryMode) => void;
  onTools?: () => void;
  principal: Principal;
  onExpired: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [page, setPage] = useState<Page>({ view: 'dashboard' });
  const [curriculumKey, setCurriculumKey] = useState(0);
  const [returnClass, setReturnClass] = useState<TeacherClass | null>(null);
  const [dirty, setDirty] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const busyChanged = useCallback((busy: boolean) => setCreateBusy(busy), []);
  useEffect(() => {
    onBusyChange(createBusy || dirty);
  }, [createBusy, dirty, onBusyChange]);
  const menu = useWorkspaceMenu();
  function navigate(next: Page) {
    // UI-TASTE-01: with an overlay open, choosing the page underneath only closes the overlay;
    // the page, its selection and any unsaved draft stay exactly as they were.
    if (overlayKey && next.view === page.view) {
      onCloseOverlay?.();
      return false;
    }
    if (dirty && !window.confirm('Bạn có thay đổi chưa lưu. Rời trình soạn bài?')) return false;
    setDirty(false);
    onCloseOverlay?.();
    if (next.view === 'curriculum' && page.view === 'curriculum')
      setCurriculumKey((value) => value + 1);
    setPage(next);
    return true;
  }
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  async function logout() {
    if (logoutBusy || createBusy) return;
    if (dirty && !window.confirm('Bạn có thay đổi chưa lưu. Đăng xuất?')) return;
    setLogoutBusy(true);
    setLogoutError(null);
    try {
      await studentApi.logout();
      onExpired();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExpired();
      else setLogoutError(teacherError(error));
    } finally {
      setLogoutBusy(false);
    }
  }
  if (!canTeach(principal))
    return <p role="alert">Tài khoản này không có quyền truy cập giao diện giáo viên.</p>;
  return (
    <fieldset
      className="tw-workspace"
      disabled={createBusy}
      aria-busy={createBusy}
      style={{ minWidth: 0 }}
    >
      <aside className={`tw-sidebar ${menu.sidebarClass}`}>
        <div className="ink-sidebar-top">
          <WorkspaceBrand />
          {menu.button}
        </div>
        <nav aria-label="Điều hướng giáo viên" {...menu.navProps}>
          <button
            className={page.view === 'dashboard' && !overlayKey ? 'tw-nav active' : 'tw-nav'}
            aria-current={page.view === 'dashboard' && !overlayKey ? 'page' : undefined}
            onClick={() => navigate({ view: 'dashboard' })}
          >
            <TeacherNavIcon name="dashboard" />
            <span>Tổng quan</span>
          </button>
          <button
            className={page.view === 'curriculum' && !overlayKey ? 'tw-nav active' : 'tw-nav'}
            aria-current={page.view === 'curriculum' && !overlayKey ? 'page' : undefined}
            onClick={() => {
              if (navigate({ view: 'curriculum' })) setReturnClass(null);
            }}
          >
            <TeacherNavIcon name="curriculum" />
            <span>Khóa học & bài học</span>
          </button>
          <button
            className={page.view === 'assign' && !overlayKey ? 'tw-nav active' : 'tw-nav'}
            aria-current={page.view === 'assign' && !overlayKey ? 'page' : undefined}
            onClick={() => navigate({ view: 'assign' })}
          >
            <TeacherNavIcon name="assign" />
            <span>Giao bài</span>
          </button>
          <button
            className={page.view === 'admissions' && !overlayKey ? 'tw-nav active' : 'tw-nav'}
            aria-current={page.view === 'admissions' && !overlayKey ? 'page' : undefined}
            onClick={() => navigate({ view: 'admissions' })}
          >
            <TeacherNavIcon name="admissions" />
            <span>Duyệt đăng ký</span>
          </button>
          {onDictionary ? (
            <>
              <button
                className="tw-nav"
                disabled={createBusy || dirty}
                aria-current={overlayKey === 'reference' ? 'page' : undefined}
                onClick={() => onDictionary('reference')}
              >
                <TeacherNavIcon name="dictionary" />
                <span>Từ điển</span>
              </button>
              <button
                className="tw-nav"
                disabled={createBusy || dirty}
                aria-current={overlayKey === 'specialties' ? 'page' : undefined}
                onClick={() => onDictionary('specialties')}
              >
                <TeacherNavIcon name="specialties" />
                <span>Tiếng Trung chuyên ngành</span>
              </button>
              {principal.roles.includes('ADMIN') ? (
                <button
                  className="tw-nav"
                  disabled={createBusy || dirty}
                  aria-current={overlayKey === 'admin' ? 'page' : undefined}
                  onClick={() => onDictionary('admin')}
                >
                  <TeacherNavIcon name="dictionary" />
                  <span>Quản lý từ điển</span>
                </button>
              ) : null}
            </>
          ) : null}
          {onTools ? (
            <button
              type="button"
              className="tw-nav"
              data-learning-tools-trigger
              aria-current={overlayKey === 'tools' ? 'page' : undefined}
              onClick={onTools}
            >
              <TeacherNavIcon name="tools" />
              <span>Công cụ học tập</span>
            </button>
          ) : null}
        </nav>
        <div className="tw-profile" {...menu.profileProps}>
          <strong>{principal.displayName || principal.login}</strong>
          <small>{principal.roles.includes('ADMIN') ? 'Quản trị viên' : 'Giáo viên'}</small>
          <button
            className="clp-button clp-button--secondary"
            onClick={() => void logout()}
            disabled={logoutBusy}
          >
            {logoutBusy ? 'Đang đăng xuất…' : 'Đăng xuất'}
          </button>
        </div>
      </aside>
      <div className="tw-content" inert={menu.contentInert}>
        {logoutError ? (
          <p role="alert" className="clp-error">
            {logoutError} Bạn chưa đăng xuất.
          </p>
        ) : null}
        {overlay}
        <div hidden={Boolean(overlay)}>
          {page.view !== 'dashboard' &&
          page.view !== 'curriculum' &&
          page.view !== 'assign' &&
          page.view !== 'admissions' ? (
            <nav className="tw-breadcrumb" aria-label="Đường dẫn điều hướng">
              <button onClick={() => navigate({ view: 'dashboard' })}>Tất cả lớp học</button>
              <span aria-hidden="true">/</span>
              {page.view === 'student' ? (
                <button onClick={() => setPage({ view: 'class', klass: page.klass })}>
                  {page.klass.title}
                </button>
              ) : (
                <span>{page.klass.title}</span>
              )}
            </nav>
          ) : null}
          {page.view === 'admissions' ? (
            <AdmissionReviews onExpired={onExpired} onBusyChange={busyChanged} />
          ) : null}
          {page.view === 'curriculum' ? (
            <Curriculum
              key={curriculumKey}
              onExpired={onExpired}
              onDirtyChange={setDirty}
              onBusyChange={busyChanged}
              onAssign={() =>
                navigate(returnClass ? { view: 'class', klass: returnClass } : { view: 'assign' })
              }
            />
          ) : null}
          {page.view === 'assign' ? (
            <AssignmentClassPicker
              onExpired={onExpired}
              onAuthor={() => {
                setReturnClass(null);
                navigate({ view: 'curriculum' });
              }}
              onOpen={(klass) => setPage({ view: 'class', klass })}
            />
          ) : null}
          {page.view === 'dashboard' ? (
            <Dashboard
              onExpired={onExpired}
              onAuthor={() => {
                if (navigate({ view: 'curriculum' })) setReturnClass(null);
              }}
              onReview={() => navigate({ view: 'admissions' })}
              onAssign={() => navigate({ view: 'assign' })}
              onBusyChange={busyChanged}
              onOpen={(klass) => setPage({ view: 'class', klass })}
            />
          ) : null}
          {page.view === 'class' ? (
            <ClassDetail
              key={page.klass.classId}
              klass={page.klass}
              onExpired={onExpired}
              onAuthor={() => {
                setReturnClass(page.klass);
                navigate({ view: 'curriculum' });
              }}
              onBusyChange={busyChanged}
              onOpen={(student) => setPage({ view: 'student', klass: page.klass, student })}
            />
          ) : null}
          {page.view === 'student' ? (
            <StudentPage
              key={`${page.klass.classId}/${page.student.studentId}`}
              classId={page.klass.classId}
              studentId={page.student.studentId}
              onBusyChange={busyChanged}
              onAuthor={() => {
                setReturnClass(page.klass);
                navigate({ view: 'curriculum' });
              }}
              onExpired={onExpired}
            />
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}

function ClassDetail({
  klass: initialClass,
  onExpired,
  onOpen,
  onBusyChange,
  onAuthor,
}: {
  klass: TeacherClass;
  onAuthor: () => void;
  onExpired: () => void;
  onOpen: (student: RosterStudent) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [klass, setKlass] = useState(initialClass);
  const load = useCallback(() => teacherApi.roster(klass.classId), [klass.classId]);
  const resource = useResource(load, onExpired);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  return (
    <>
      <p className="tw-eyebrow">Lớp học · {klass.term || 'Chưa đặt học kỳ'}</p>
      <div className="tw-section-heading">
        <h1>{klass.title}</h1>
        <button className="clp-button clp-button--secondary" onClick={() => setEditing(!editing)}>
          Chỉnh sửa lớp học
        </button>
        <button className="clp-button clp-button--secondary" onClick={resource.refresh}>
          Tải lại danh sách học viên
        </button>
      </div>
      {editing ? (
        <CreateClassForm
          initialClass={klass}
          onExpired={onExpired}
          onBusyChange={onBusyChange}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            if (saved) setKlass(saved);
            setEditing(false);
            setNotice('Đã lưu lớp học. Về tổng quan để tải thông tin mới.');
          }}
        />
      ) : null}
      {notice ? (
        <p className="tw-notice" role="status">
          {notice}
        </p>
      ) : null}
      <ResourceView state={resource.state} retry={resource.refresh}>
        {({ students }) => (
          <>
            {students.length ? (
              <AssignmentForm
                classId={klass.classId}
                onAuthor={onAuthor}
                onBusyChange={onBusyChange}
                studentId={students.map((student) => student.studentId)}
                onExpired={onExpired}
                onSaved={() => {
                  setNotice(
                    'Đã giao bài hoặc bài đã có cho toàn bộ học viên đang hiển thị. Mở hồ sơ để xem chi tiết.',
                  );
                  resource.refresh();
                }}
              />
            ) : (
              <p role="status">Lớp chưa có học viên. Thêm học viên bên dưới trước khi giao bài.</p>
            )}
            <section className="tw-panel">
              <h2>Học viên & kết quả</h2>
              <p className="clp-muted">Mở hồ sơ để xem bài đã giao và tiến độ từng học viên.</p>
              <Roster students={students} onOpen={onOpen} />
              <p className="tw-fine">Hiển thị tối đa 200 học viên đã ghi danh.</p>
            </section>
          </>
        )}
      </ResourceView>
      <ClassEnrollmentPanel
        classId={klass.classId}
        onExpired={onExpired}
        onEnrolled={resource.refresh}
        onBusyChange={onBusyChange}
      />
    </>
  );
}

function StudentPage({
  classId,
  studentId,
  onExpired,
  onBusyChange,
  onAuthor,
}: {
  onBusyChange: (busy: boolean) => void;
  classId: string;
  studentId: string;
  onAuthor: () => void;
  onExpired: () => void;
}) {
  const load = useCallback(() => teacherApi.detail(classId, studentId), [classId, studentId]);
  const resource = useResource(load, onExpired);
  const [notice, setNotice] = useState('');
  return (
    <>
      <div className="tw-toolbar">
        <button className="clp-button clp-button--secondary" onClick={resource.refresh}>
          Tải lại hồ sơ
        </button>
      </div>
      {notice ? (
        <p role="status" className="tw-notice">
          {notice}
        </p>
      ) : null}
      <ResourceView state={resource.state} retry={resource.refresh}>
        {(detail) => (
          <>
            <StudentRecord detail={detail} />
            <AssignmentForm
              onAuthor={onAuthor}
              onBusyChange={onBusyChange}
              classId={classId}
              studentId={studentId}
              onExpired={onExpired}
              onSaved={() => {
                setNotice('Đã giao bài học.');
                resource.refresh();
              }}
            />
          </>
        )}
      </ResourceView>
    </>
  );
}

function AssignmentClassPicker({
  onExpired,
  onAuthor,
  onOpen,
}: {
  onExpired: () => void;
  onAuthor: () => void;
  onOpen: (klass: TeacherClass) => void;
}) {
  const resource = useResource(teacherApi.classes, onExpired);
  return (
    <section>
      <p className="tw-eyebrow">Giao bài cho học viên</p>
      <h1>Giao bài</h1>
      <p>1. Chọn lớp bên dưới → 2. Chọn bài học đã xuất bản → 3. Đặt hạn nộp và giao bài.</p>
      <p className="clp-actions">
        <button className="clp-button clp-button--secondary" onClick={onAuthor}>
          Soạn và xuất bản bài học
        </button>
      </p>
      <ResourceView state={resource.state} retry={resource.refresh}>
        {({ classes }) => (
          <ClassCards classes={classes} onOpen={onOpen} actionLabel="Giao bài cho lớp →" />
        )}
      </ResourceView>
    </section>
  );
}
