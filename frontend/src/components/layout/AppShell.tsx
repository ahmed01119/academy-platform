'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PushPrompt } from '@/features/notifications/PushPrompt';
import { InAppAnnouncements } from '@/features/announcements/components/InAppAnnouncements';
import { usePathname } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { AcademyTabIdentity } from '@/features/branding/components/AcademyTabIdentity';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface AppShellProps {
  children: React.ReactNode;
  /** Kept for compatibility: the frame always shows the menu on pages that use AppShell. */
  hideSidebar?: boolean;
  breadcrumbs?: BreadcrumbItem[];
}

/**
 * Top-level routes whose pages render inside AppShell. Used only for the server render and the first paint, before
 * the page has said so itself (see AppShellFrame); after that the mounted AppShell instances decide.
 */
const SHELL_ROUTES = [
  'account',
  'attendance',
  'branches',
  'coach',
  'dashboard',
  'evaluations',
  'finance',
  'groups',
  'guardian',
  'payments',
  'platform',
  'player',
  'players',
  'reports',
  'sessions',
  'settings',
];

export function isShellRoute(pathname: string | null): boolean {
  const first = (pathname ?? '').split('/')[1] ?? '';
  return SHELL_ROUTES.includes(first);
}

interface ShellRegistry {
  register: (id: number, breadcrumbs: BreadcrumbItem[] | undefined) => void;
  unregister: (id: number) => void;
}

const ShellRegistryContext = createContext<ShellRegistry | null>(null);

let nextShellId = 0;

// useLayoutEffect warns during the server render; the effect only matters in the browser.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The persistent app frame (menu, top bar and the scrolling content area), mounted once in the root layout.
 *
 * Pages used to render the whole frame themselves, so every navigation — and every route's loading.tsx in
 * between — unmounted and rebuilt the menu and the top bar: the menu jumped back to the top, the notification badge
 * reset and refetched, and the entrance animation replayed (owner request 2026-11-30). Now the frame stays mounted and
 * a page's <AppShell> only registers itself (and its breadcrumbs) here.
 *
 * The wrapper elements around `children` are the same whether the frame shows or not (only their classes change), so
 * showing or hiding the frame never remounts the page.
 */
export function AppShellFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [registrations, setRegistrations] = useState<
    ReadonlyArray<{ id: number; breadcrumbs?: BreadcrumbItem[] }>
  >([]);
  const [hasRegistered, setHasRegistered] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const registry = useMemo<ShellRegistry>(
    () => ({
      register: (id, breadcrumbs) => {
        setHasRegistered(true);
        setRegistrations((prev) => [...prev.filter((r) => r.id !== id), { id, breadcrumbs }]);
      },
      unregister: (id) => setRegistrations((prev) => prev.filter((r) => r.id !== id)),
    }),
    [],
  );

  // A new page starts at the top, and the mobile menu closes (both used to come with the remount).
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
    setIsMobileSidebarOpen(false);
  }, [pathname]);

  const showFrame = hasRegistered ? registrations.length > 0 : isShellRoute(pathname);
  const breadcrumbs = registrations[registrations.length - 1]?.breadcrumbs;

  return (
    <ShellRegistryContext.Provider value={registry}>
      {/* Print: only the page content, on as many sheets as it needs (no menus, no inner scroll box cutting it off). */}
      <div
        className={
          showFrame
            ? 'h-dvh flex w-full bg-(--bg-base) text-(--text-main) overflow-hidden transition-colors print:block print:h-auto print:overflow-visible print:bg-white'
            : 'contents'
        }
      >
        {showFrame && (
          <div className="contents print:hidden">
            <AcademyTabIdentity />
            <React.Suspense
              fallback={<div className="w-16 shrink-0 h-full bg-[var(--bg-surface)]" />}
            >
              <Sidebar
                isMobileOpen={isMobileSidebarOpen}
                onCloseMobile={() => setIsMobileSidebarOpen(false)}
              />
            </React.Suspense>
          </div>
        )}

        {/* Main view: pinned top bar and an independently scrolling content area. h-dvh (the visible height) rather than
            h-screen: on iPhone 100vh is taller than the screen under Safari's bars, so the page itself scrolled and
            took the top bar with it (dvh: iOS 15.4+, Chrome 108+). */}
        <div
          className={
            showFrame
              ? 'flex flex-1 flex-col min-w-0 h-dvh overflow-hidden print:block print:h-auto print:overflow-visible'
              : 'contents'
          }
        >
          {showFrame && (
            <div className="shrink-0 z-30 print:hidden">
              <Topbar onOpenMobile={() => setIsMobileSidebarOpen(true)} breadcrumbs={breadcrumbs} />
            </div>
          )}

          <div
            ref={contentRef}
            role={showFrame ? 'main' : undefined}
            className={
              showFrame
                ? 'flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 overflow-y-auto overflow-x-hidden overscroll-y-contain focus:outline-none print:max-w-none print:overflow-visible print:p-0'
                : 'contents'
            }
          >
            {showFrame && <InAppAnnouncements />}
            {showFrame && <PushPrompt />}
            {children}
          </div>
        </div>
      </div>
    </ShellRegistryContext.Provider>
  );
}

/**
 * Marks a page as an app page: the persistent frame (AppShellFrame) shows the menu and top bar around it, with these
 * breadcrumbs. Outside the frame (tests, a page rendered on its own) it renders the full frame itself.
 */
export function AppShell({ children, breadcrumbs }: AppShellProps) {
  const registry = useContext(ShellRegistryContext);
  const idRef = useRef<number | null>(null);
  if (idRef.current === null) idRef.current = ++nextShellId;
  const id = idRef.current;
  const breadcrumbsKey = JSON.stringify(breadcrumbs ?? null);

  useIsomorphicLayoutEffect(() => {
    if (!registry) return;
    registry.register(id, breadcrumbs);
    // breadcrumbsKey stands for the breadcrumbs' content (pages pass a new array on every render).
  }, [registry, id, breadcrumbsKey]);

  useIsomorphicLayoutEffect(() => {
    if (!registry) return;
    return () => registry.unregister(id);
  }, [registry, id]);

  if (!registry) {
    return (
      <AppShellFrame>
        <AppShell breadcrumbs={breadcrumbs}>{children}</AppShell>
      </AppShellFrame>
    );
  }
  // The page's own content fades in; the frame around it stays still.
  return <div className="space-y-6 animate-fade-in">{children}</div>;
}

export default AppShell;
