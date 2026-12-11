import type { DictionaryMode } from './dictionary/Dictionary';
import { StudentReturn } from './StudentReturn';
import { HomeHub } from './home/HomeHub';
import { takeHanNguReturn as takeStoredReturn } from './home/han-ngu-return';
/**
 * CLP SPA root (CP-00 skeleton + CP-05 student MVP).
 *
 * Student path:
 *   LOGIN → TODAY → CONTINUE → EXERCISE → RESULT → NEXT
 *
 * TW-01 adds an API-backed Không gian giáo viên. Role hints select navigation,
 * never permissions. On reload `/auth/me` restores the cookie session; only
 * the Student exercise identifier may be retained, never Teacher data/tokens.
 * All privileged calls are independently authorised server-side.
 */
import { studentError, ui } from './ui-vi';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, studentApi, type Principal, type ResultView } from './api/client';
import type { ExerciseDraft } from './screens/ExerciseScreen';
import {
  forgetExercise,
  isExercisePaused,
  pauseExercise,
  recalledExercise,
  rememberExercise,
} from './exercise-resume';
import { LoginScreen } from './screens/LoginScreen';
import { ResultScreen } from './screens/ResultScreen';
import { TodayScreen } from './screens/TodayScreen';
import { canStudy, canTeach } from './teacher/model';
import { PreviewEntry } from './lesson-preview/PreviewEntry';

// UI-TASTE-01: role- and screen-specific code loads on demand (no behaviour change).
const TeacherWorkspace = lazy(() =>
  import('./teacher/TeacherWorkspace').then((m) => ({ default: m.TeacherWorkspace })),
);
const StudentWorkspace = lazy(() =>
  import('./classrooms/StudentWorkspace').then((m) => ({ default: m.StudentWorkspace })),
);
const Dictionary = lazy(() =>
  import('./dictionary/Dictionary').then((m) => ({ default: m.Dictionary })),
);
const LearningTools = lazy(() =>
  import('./learning-tools/LearningTools').then((m) => ({ default: m.LearningTools })),
);
const LessonReader = lazy(() =>
  import('./lesson-preview/LessonReader').then((m) => ({ default: m.LessonReader })),
);
const ExerciseScreen = lazy(() =>
  import('./screens/ExerciseScreen').then((m) => ({ default: m.ExerciseScreen })),
);

type Step =
  | { view: 'boot' }
  | { view: 'home' }
  | { view: 'login' }
  | { view: 'today' }
  | { view: 'student' }
  | { view: 'lesson-preview' }
  | { view: 'teacher' }
  | { view: 'unauthorized' }
  | { view: 'exercise'; sessionId: string }
  | { view: 'result'; result: ResultView };

/** HANNGU-01: links from the static Hán ngữ page into the SPA. */
type HomeLink = 'login' | 'tools' | 'dictionary';
function readHomeLink(): HomeLink | null {
  const hash = window.location.hash;
  const link: HomeLink | null =
    hash === '#dang-nhap' || hash === '#khong-gian'
      ? 'login'
      : hash === '#cong-cu'
        ? 'tools'
        : hash === '#tu-dien'
          ? 'dictionary'
          : null;
  if (link)
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return link;
}
const takeHanNguReturn = () => takeStoredReturn(sessionStorage);
function workspaceFor(p: Principal): Step {
  return { view: canTeach(p) ? 'teacher' : canStudy(p) ? 'student' : 'unauthorized' };
}

export function App() {
  const [principal, setPrincipal] = useState<Principal | null>(null);
  const pendingDictionary = useRef(false);
  const [step, setStep] = useState<Step>({ view: 'boot' });
  const [toolsOpen, setToolsOpen] = useState(false);
  const [dictionaryMode, setDictionaryMode] = useState<DictionaryMode | null>(null);
  const [nextBusy, setNextBusy] = useState(false);
  const [teacherBusy, setTeacherBusy] = useState(false);
  const [exerciseBusy, setExerciseBusy] = useState(false);
  const drafts = useRef<Record<string, ExerciseDraft>>({});
  useEffect(() => {
    if (!teacherBusy && !exerciseBusy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [teacherBusy, exerciseBusy]);
  const [nextError, setNextError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const me = await studentApi.me();
        if (cancelled) return;
        setPrincipal(me);
        const resumable = me && canStudy(me) ? recalledExercise(sessionStorage) : null;
        // Signed-in pages always carry a hash (#khong-gian, or a skip/section anchor);
        // a bare "/" is the public home.
        const hadHash = window.location.hash.length > 1;
        const link = readHomeLink();
        // A pending return only matters for a visitor who is about to sign in.
        if (me || link !== 'login') takeHanNguReturn();
        if (me && resumable && !isExercisePaused(sessionStorage, resumable)) {
          setStep({ view: 'exercise', sessionId: resumable });
        } else if (link === 'login' || (me && !link && hadHash)) {
          setStep(me ? workspaceFor(me) : { view: 'login' });
        } else if (link === 'dictionary') {
          if (me) {
            setStep({ view: 'home' });
            setDictionaryMode('reference');
          } else {
            pendingDictionary.current = true;
            setStep({ view: 'login' });
          }
        } else {
          setStep({ view: 'home' });
          if (link === 'tools') setToolsOpen(true);
        }
      } catch {
        if (!cancelled) setStep({ view: 'home' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toLogin = useCallback(() => {
    drafts.current = {};
    takeHanNguReturn();
    forgetExercise(sessionStorage);
    setPrincipal(null);
    setTeacherBusy(false);
    setNextError(null);
    setDictionaryMode(null);
    // UI-TASTE-01: overlays now sit inside the workspace, so logout can happen with tools open.
    setToolsOpen(false);
    setStep({ view: 'login' });
  }, []);

  const requestNext = useCallback(async () => {
    setNextBusy(true);
    setNextError(null);
    try {
      const exercise = await studentApi.next();
      rememberExercise(sessionStorage, exercise.sessionId);
      setStep({ view: 'exercise', sessionId: exercise.sessionId });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        toLogin();
        return;
      }
      if (err instanceof ApiError && err.code === 'NO_CONTENT') {
        // Nothing published/due: the empty state lives on TODAY.
        setStep({ view: 'today' });
        return;
      }
      setNextError(studentError(err, 'Không thể mở bài tập tiếp theo. Vui lòng thử lại.'));
    } finally {
      setNextBusy(false);
    }
  }, [toLogin]);

  const onResult = useCallback((result: ResultView) => {
    delete drafts.current[result.sessionId];
    if (
      result.integrityStatus === 'COMPLETE' &&
      recalledExercise(sessionStorage) === result.sessionId
    )
      forgetExercise(sessionStorage);
    setNextError(null);
    setStep({ view: 'result', result });
  }, []);
  const exerciseUnavailable = useCallback(() => {
    const id = recalledExercise(sessionStorage);
    if (id) delete drafts.current[id];
    forgetExercise(sessionStorage);
    setStep({ view: 'student' });
  }, []);
  const currentDraft =
    step.view === 'exercise' ? (drafts.current[step.sessionId] ??= {}) : undefined;
  const inWorkspace = step.view === 'teacher' || step.view === 'student';
  const closeTools = () => {
    setToolsOpen(false);
    setDictionaryMode(null);
    // Return focus to a trigger the user can see; on mobile the nav copy is collapsed.
    requestAnimationFrame(() => {
      const visible = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[data-learning-tools-trigger], .ink-menu-toggle',
        ),
      ].find((el) => el.getClientRects().length > 0);
      visible?.focus();
    });
  };
  const openDictionary = (mode: DictionaryMode) => {
    setToolsOpen(false);
    setDictionaryMode(mode);
  };
  const openTools = () => {
    setDictionaryMode(null);
    setToolsOpen(true);
  };
  const closeOverlay = () => {
    setToolsOpen(false);
    setDictionaryMode(null);
  };
  /** Home and the Hán ngữ page: the dictionary needs a session, so visitors sign in first. */
  const openHubDictionary = useCallback(() => {
    if (principal) {
      setToolsOpen(false);
      setDictionaryMode('reference');
    } else {
      pendingDictionary.current = true;
      setStep({ view: 'login' });
    }
  }, [principal]);
  useEffect(() => {
    const onHash = () => {
      if (step.view === 'boot' || teacherBusy || exerciseBusy) return;
      const link = readHomeLink();
      if (link === 'tools' || link === 'dictionary') takeHanNguReturn();
      if (link === 'tools') {
        setDictionaryMode(null);
        setToolsOpen(true);
      } else if (link === 'dictionary') {
        openHubDictionary();
      } else if (link === 'login' && principal && inWorkspace) {
        // Back onto #khong-gian inside a workspace: keep the current view and place.
        takeHanNguReturn();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search + '#khong-gian',
        );
      } else if (link === 'login') {
        if (principal) takeHanNguReturn();
        setToolsOpen(false);
        setDictionaryMode(null);
        setStep(principal ? workspaceFor(principal) : { view: 'login' });
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [step.view, inWorkspace, teacherBusy, exerciseBusy, principal, openHubDictionary]);
  const onHome = step.view === 'home';
  // The address keeps #khong-gian while signed in past the home page, so a reload
  // returns to the workspace (the boot step reads it like the sign-in link) without storage.
  const signedInView = principal !== null && step.view !== 'home' && step.view !== 'boot';
  const booting = step.view === 'boot';
  useEffect(() => {
    // Boot reads the link first; clearing it earlier would lose the workspace on reload.
    if (booting) return;
    const { pathname, search, hash } = window.location;
    if (signedInView && hash !== '#khong-gian')
      window.history.replaceState(null, '', pathname + search + '#khong-gian');
    else if (!signedInView && hash === '#khong-gian')
      window.history.replaceState(null, '', pathname + search);
  }, [booting, signedInView]);
  const backLabel = onHome ? '← Trang chủ' : undefined;
  const loadingFallback = (
    <p role="status" className="clp-loading">
      {ui.common.loading}
    </p>
  );
  // Overlays suspend in their own boundary so the workspace underneath is never hidden.
  const toolsView = toolsOpen ? (
    <Suspense fallback={loadingFallback}>
      <LearningTools onClose={closeTools} closeLabel={backLabel} />
    </Suspense>
  ) : null;
  const dictionaryView =
    dictionaryMode && principal ? (
      <Suspense fallback={loadingFallback}>
        <Dictionary
          key={dictionaryMode}
          mode={dictionaryMode}
          closeLabel={backLabel}
          onExpired={toLogin}
          onClose={() => setDictionaryMode(null)}
        />
      </Suspense>
    ) : null;
  // Inside a workspace the overlay keeps the sidebar; elsewhere it replaces the page.
  const workspaceOverlay = inWorkspace ? (toolsView ?? dictionaryView) : null;
  const overlayKey = !inWorkspace ? null : toolsOpen ? 'tools' : dictionaryMode;

  return (
    <>
      <a className="clp-skip-link" href="#clp-main">
        {ui.app.skip}
      </a>
      <div
        className={
          step.view === 'teacher' || step.view === 'student'
            ? 'clp-shell tw-shell'
            : onHome
              ? 'clp-shell clp-shell--hub'
              : 'clp-shell'
        }
      >
        <header
          className={inWorkspace ? 'clp-header--teacher' : undefined}
          hidden={
            onHome || (inWorkspace && !(principal && canTeach(principal) && canStudy(principal)))
          }
        >
          <p hidden={inWorkspace || step.view === 'login'}>{ui.app.title}</p>
          {principal && canTeach(principal) && canStudy(principal) ? (
            <nav className="clp-actions" aria-label="Chuyển không gian học tập">
              <button
                className="clp-button clp-button--secondary"
                aria-pressed={step.view === 'teacher'}
                disabled={teacherBusy || exerciseBusy}
                onClick={() => setStep({ view: 'teacher' })}
              >
                Giáo viên
              </button>
              <button
                className="clp-button clp-button--secondary"
                aria-pressed={step.view !== 'teacher'}
                disabled={teacherBusy || exerciseBusy}
                onClick={() => setStep({ view: 'student' })}
              >
                Học viên
              </button>
            </nav>
          ) : null}
        </header>
        <main id="clp-main" tabIndex={-1}>
          <Suspense fallback={loadingFallback}>
            {!toolsOpen &&
            step.view !== 'teacher' &&
            step.view !== 'student' &&
            step.view !== 'login' &&
            !onHome ? (
              <p className="learning-tool-entry">
                <button
                  type="button"
                  className="clp-button clp-button--secondary"
                  data-learning-tools-trigger
                  disabled={exerciseBusy}
                  onClick={() => setToolsOpen(true)}
                >
                  Công cụ học tập
                </button>
              </p>
            ) : null}
            {inWorkspace ? null : toolsView}
            {inWorkspace ? null : dictionaryView}
            <div hidden={!inWorkspace && (toolsOpen || dictionaryMode !== null)}>
              {step.view === 'boot' ? (
                <p role="status" className="clp-loading">
                  {ui.common.loading}
                </p>
              ) : null}

              {onHome ? (
                <HomeHub
                  signedIn={principal !== null}
                  workspaceLabel={
                    principal
                      ? canTeach(principal)
                        ? 'Không gian giáo viên'
                        : canStudy(principal)
                          ? 'Lớp học của tôi'
                          : null
                      : null
                  }
                  onTools={openTools}
                  onDictionary={openHubDictionary}
                  onLogin={() => setStep({ view: 'login' })}
                  onWorkspace={() => principal && setStep(workspaceFor(principal))}
                />
              ) : null}

              {step.view === 'login' ? (
                <>
                  <p className="learning-tool-entry home-back">
                    <button
                      type="button"
                      className="clp-button clp-button--secondary"
                      onClick={() => {
                        pendingDictionary.current = false;
                        takeHanNguReturn();
                        setStep({ view: 'home' });
                      }}
                    >
                      ← Trang chủ
                    </button>
                  </p>
                  <LoginScreen
                    onAuthenticated={(p) => {
                      setPrincipal(p);
                      const back = takeHanNguReturn();
                      if (back) {
                        window.location.assign(back);
                        return;
                      }
                      if (pendingDictionary.current) {
                        pendingDictionary.current = false;
                        setStep({ view: 'home' });
                        setDictionaryMode('reference');
                      } else {
                        setStep(workspaceFor(p));
                      }
                    }}
                  />
                </>
              ) : null}

              {step.view === 'teacher' && principal ? (
                <TeacherWorkspace
                  key={principal.publicId}
                  principal={principal}
                  onExpired={toLogin}
                  onDictionary={openDictionary}
                  onTools={openTools}
                  overlay={workspaceOverlay}
                  overlayKey={overlayKey}
                  onCloseOverlay={closeOverlay}
                  onBusyChange={setTeacherBusy}
                />
              ) : null}
              {step.view === 'unauthorized' ? (
                <p role="alert">
                  Tài khoản này chưa có quyền truy cập giao diện học viên hoặc giáo viên. Vui lòng
                  liên hệ quản trị viên.
                </p>
              ) : null}

              {step.view === 'today' && principal ? (
                <>
                  <StudentReturn onClick={() => setStep({ view: 'student' })} />
                  <p>Tự học độc lập — không phải danh sách bài được giao theo lớp.</p>
                  <PreviewEntry onOpen={() => setStep({ view: 'lesson-preview' })} />
                  <TodayScreen
                    principal={principal}
                    onContinue={() => void requestNext()}
                    onLoggedOut={toLogin}
                  />
                </>
              ) : null}
              {step.view === 'student' && principal && canStudy(principal) ? (
                <StudentWorkspace
                  onResumeExercise={
                    recalledExercise(sessionStorage)
                      ? () => {
                          const id = recalledExercise(sessionStorage);
                          if (id) {
                            rememberExercise(sessionStorage, id);
                            setStep({ view: 'exercise', sessionId: id });
                          }
                        }
                      : undefined
                  }
                  onDictionary={openDictionary}
                  onTools={openTools}
                  overlay={workspaceOverlay}
                  overlayKey={overlayKey}
                  onCloseOverlay={closeOverlay}
                  accountId={principal.publicId}
                  onResult={onResult}
                  onExpired={toLogin}
                  onSelfStudy={() => setStep({ view: 'today' })}
                  onExercise={(exercise) => {
                    rememberExercise(sessionStorage, exercise.sessionId);
                    setStep({ view: 'exercise', sessionId: exercise.sessionId });
                  }}
                />
              ) : null}
              {step.view === 'lesson-preview' && principal && canStudy(principal) ? (
                <LessonReader onBack={() => setStep({ view: 'today' })} />
              ) : null}

              {step.view === 'exercise' ? (
                <ExerciseScreen
                  key={step.sessionId}
                  draft={currentDraft}
                  sessionId={step.sessionId}
                  onResult={onResult}
                  onExpired={toLogin}
                  onUnavailable={exerciseUnavailable}
                  onBusyChange={setExerciseBusy}
                  onLeave={() => {
                    pauseExercise(sessionStorage, step.sessionId);
                    setStep({ view: 'student' });
                  }}
                />
              ) : null}

              {step.view === 'result' ? (
                <>
                  <StudentReturn onClick={() => setStep({ view: 'student' })} />
                  <p>
                    Nút bài tiếp theo sử dụng hàng đợi tự học, không xác nhận hoàn thành bài được
                    giao.
                  </p>
                  <ResultScreen
                    result={step.result}
                    onNext={() => void requestNext()}
                    onToday={() => setStep({ view: 'today' })}
                    nextBusy={nextBusy}
                    nextError={nextError}
                  />
                </>
              ) : null}
            </div>
          </Suspense>
        </main>
      </div>
    </>
  );
}
