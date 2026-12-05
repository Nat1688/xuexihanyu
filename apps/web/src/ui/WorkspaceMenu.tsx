import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from 'react';

/**
 * UI-TASTE-01 presentation only: below 1024px the workspace sidebar collapses into a top
 * bar with this menu button. It owns no navigation or data; the caller's buttons keep
 * their handlers and guards. Choosing any button inside the menu closes it.
 */
export function useWorkspaceMenu() {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const navId = useId();
  const close = useCallback(() => setOpen(false), []);
  // While the full-screen menu is open the page behind it neither scrolls nor takes focus.
  useEffect(() => {
    document.documentElement.classList.toggle('clp-menu-open', open);
    return () => document.documentElement.classList.remove('clp-menu-open');
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onResize = () => {
      if (window.matchMedia('(min-width: 1024px)').matches) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);
  // Choosing a destination closes the menu. The chosen button is then hidden with the menu,
  // so focus moves to the menu button instead of dropping to <body>.
  const onNavClick = useCallback((event: MouseEvent<HTMLElement>) => {
    if (!(event.target as HTMLElement).closest('button')) return;
    setOpen(false);
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || active.getClientRects().length === 0)
        toggleRef.current?.focus();
    });
  }, []);
  return {
    open,
    close,
    navId,
    sidebarClass: open ? 'is-open' : '',
    navProps: { id: navId, onClick: onNavClick },
    // Logout lives outside the nav; close the menu so its error message is visible.
    profileProps: { onClick: onNavClick },
    contentInert: open,
    button: (
      <button
        ref={toggleRef}
        type="button"
        className="clp-button clp-button--secondary ink-menu-toggle"
        aria-expanded={open}
        aria-controls={navId}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d={open ? 'M6 6l12 12M18 6 6 18' : 'M4 7h16M4 12h16M4 17h16'} />
        </svg>
        <span>{open ? 'Đóng menu' : 'Menu'}</span>
      </button>
    ),
  };
}
