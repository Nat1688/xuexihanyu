import type { DictionaryMode } from './dictionary/Dictionary';
import { HomeHub } from './home/HomeHub';
import { takeHanNguReturn as takeStoredReturn } from './home/han-ngu-return';
/**
 * CLP SPA root.
 *
 * HUB-ONLY-01 (Owner decision 2026-12-11): the product is the three-section home
 * (Hán ngữ, Công cụ học tập, Từ điển). Signed-in accounts see only that home plus
 * the tools and dictionary overlays; admins also reach dictionary management.
 * The earlier workspaces (Hôm nay/bài tập, lớp học, giáo viên, tuyển sinh) have no
 * entry point any more; their code and data are kept, not deleted. Navigation is
 * presentation only: every protected call is authorised server-side.
 */
import { studentError, ui } from './ui-vi';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, studentApi, type Principal } from './api/client';
import { forgetExercise } from './exercise-resume';
import { LoginScreen } from './screens/LoginScreen';

const Dictionary = lazy(() =>
  import('./dictionary/Dictionary').then((m) => ({ default: m.Dictionary })),
);
const LearningTools = lazy(() =>
  import('./learning-tools/LearningTools').then((m) => ({ default: m.LearningTools })),
);

type Step = { view: 'boot' } | { view: 'home' } | { view: 'login' };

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
const isAdmin = (p: Principal | null) => p !== null && p.roles.includes('ADMIN');

export function App() {
  const [principal, setPrincipal] = useState<Principal | null>(null);
  /** Dictionary mode to open after the next sign-in (from a link, or a session that expired). */
  const pendingDictionary = useRef<DictionaryMode | null>(null);
  const [step, setStep] = useState<Step>({ view: 'boot' });
  const [toolsOpen, setToolsOpen] = useState(false);
  const [dictionaryMode, setDictionaryMode] = useState<DictionaryMode | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      // An exercise remembered by the retired student flow can no longer be resumed.
      forgetExercise(sessionStorage);
    } catch {
      // Storage may be blocked; the home still renders.
    }
    void (async () => {
      try {
        const me = await studentApi.me();
        if (cancelled) return;
        setPrincipal(me);
        const link = readHomeLink();
        // A pending return only matters for a visitor who is about to sign in.
        if (me || link !== 'login') takeHanNguReturn();
        if (link === 'login') {
          setStep(me ? { view: 'home' } : { view: 'login' });
        } else if (link === 'dictionary') {
          if (me) {
            setStep({ view: 'home' });
            setDictionaryMode('reference');
          } else {
            pendingDictionary.current = 'reference';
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

  const signedOut = useCallback((next: Step) => {
    takeHanNguReturn();
    setPrincipal(null);
    setLogoutError(null);
    setDictionaryMode(null);
    setToolsOpen(false);
    setStep(next);
  }, []);
  /** The session expired during a call: sign in again. */
  const toLogin = useCallback(() => signedOut({ view: 'login' }), [signedOut]);
  const logout = useCallback(async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setLogoutError(null);
    try {
      await studentApi.logout();
      signedOut({ view: 'home' });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) signedOut({ view: 'home' });
      else setLogoutError(studentError(err, 'Không thể đăng xuất. Vui lòng thử lại.'));
    } finally {
      setLogoutBusy(false);
    }
  }, [logoutBusy, signedOut]);

  const closeTools = () => {
    setToolsOpen(false);
    setDictionaryMode(null);
    // Return focus to a trigger the user can see.
    requestAnimationFrame(() => {
      const visible = [
        ...document.querySelectorAll<HTMLButtonElement>('[data-learning-tools-trigger]'),
      ].find((el) => el.getClientRects().length > 0);
      visible?.focus();
    });
  };
  const closeDictionary = () => {
    setDictionaryMode(null);
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('[data-dictionary-trigger]')?.focus();
    });
  };
  const openTools = () => {
    setDictionaryMode(null);
    setToolsOpen(true);
  };
  /** The dictionary needs a session, so visitors sign in first. */
  const openDictionary = useCallback(
    (mode: DictionaryMode = 'reference') => {
      if (principal) {
        setToolsOpen(false);
        // Management is admin-only; the server enforces it, the UI just never offers it.
        setDictionaryMode(mode === 'admin' && !isAdmin(principal) ? 'reference' : mode);
      } else {
        pendingDictionary.current = mode;
        setStep({ view: 'login' });
      }
    },
    [principal],
  );
  useEffect(() => {
    const onHash = () => {
      if (step.view === 'boot') return;
      const link = readHomeLink();
      if (link === 'tools' || link === 'dictionary') takeHanNguReturn();
      if (link === 'tools') {
        setDictionaryMode(null);
        setToolsOpen(true);
      } else if (link === 'dictionary') {
        openDictionary('reference');
      } else if (link === 'login') {
        if (principal) takeHanNguReturn();
        setToolsOpen(false);
        setDictionaryMode(null);
        setStep(principal ? { view: 'home' } : { view: 'login' });
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [step.view, principal, openDictionary]);

  const onHome = step.view === 'home';
  const backLabel = '← Trang chủ';
  const loadingFallback = (
    <p role="status" className="clp-loading">
      {ui.common.loading}
    </p>
  );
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
          onExpired={() => {
            // Sign in again straight back into the same dictionary view.
            const mode = dictionaryMode;
            toLogin();
            pendingDictionary.current = mode;
          }}
          onClose={closeDictionary}
        />
      </Suspense>
    ) : null;

  return (
    <>
      <a className="clp-skip-link" href="#clp-main">
        {ui.app.skip}
      </a>
      <div className={onHome ? 'clp-shell clp-shell--hub' : 'clp-shell'}>
        <main id="clp-main" tabIndex={-1}>
          {toolsView}
          {dictionaryView}
          <div hidden={toolsOpen || dictionaryView !== null}>
            {step.view === 'boot' ? (
              <p role="status" className="clp-loading">
                {ui.common.loading}
              </p>
            ) : null}

            {onHome ? (
              <HomeHub
                signedIn={principal !== null}
                isAdmin={isAdmin(principal)}
                logoutBusy={logoutBusy}
                logoutError={logoutError}
                onTools={openTools}
                onDictionary={openDictionary}
                onLogin={() => setStep({ view: 'login' })}
                onLogout={() => void logout()}
              />
            ) : null}

            {step.view === 'login' ? (
              <>
                <p className="learning-tool-entry home-back">
                  <button
                    type="button"
                    className="clp-button clp-button--secondary"
                    onClick={() => {
                      pendingDictionary.current = null;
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
                    setStep({ view: 'home' });
                    const pending = pendingDictionary.current;
                    pendingDictionary.current = null;
                    if (pending)
                      setDictionaryMode(pending === 'admin' && !isAdmin(p) ? 'reference' : pending);
                  }}
                />
              </>
            ) : null}
          </div>
        </main>
      </div>
    </>
  );
}
