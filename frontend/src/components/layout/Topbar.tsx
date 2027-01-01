'use client';

import { NotificationListSkeleton } from '@/components/ui/skeleton';
import {
  NOTIFICATIONS_CHANGED_EVENT,
  UNREAD_POLL_MS,
  isLiveStreamOpen,
  shouldPollUnread,
} from '@/features/realtime/realtime-events';
import { PushNotificationsCard } from '@/features/notifications/PushNotificationsCard';
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { portalHome, useAcademyIdentity } from '@/features/branding/brand-context';
import { AcademyMark } from '@/features/branding/components/AcademyMark';
import { ThemeToggle } from '../ThemeToggle';
import { LocaleToggle } from '../LocaleToggle';
import { CommandPalette } from '../CommandPalette';
import api from '@/api/client';
import { localizeNotification, type AppNotificationItem } from '@academy/shared';
import {
  Menu,
  Bell,
  Search,
  ChevronDown,
  LogOut,
  Sparkles,
  ChevronRight,
  ShieldAlert,
  CheckCheck,
  User,
  Zap,
} from 'lucide-react';
import { Permission } from '@academy/shared';
import { can } from '@/lib/auth/permissions';

import type { BreadcrumbItem } from './AppShell';

interface TopbarProps {
  onOpenMobile?: () => void;
  breadcrumbs?: BreadcrumbItem[];
}

/** URL prefixes with no page of their own (e.g. /attendance/sessions/[id] lives under a non-page segment). */
const NON_PAGE_PREFIXES = new Set(['/attendance/sessions', '/evaluations/player']);

export function Topbar({ onOpenMobile, breadcrumbs: customBreadcrumbs }: TopbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, activeTenant, logout } = useAuth();
  const academy = useAcademyIdentity();
  const { t, locale, isRtl } = useLocale();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  // Quick attendance is one tap away on every page for everyone who takes attendance (owner request 2026-12-28).
  const showQuickAttendance =
    can(user, activeTenant, Permission.ATTENDANCE_MARK) &&
    !pathname.startsWith('/attendance/branch');
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);

  // The notifications panel closes on Escape and on a click outside it, like any popover.
  useEffect(() => {
    if (!isNotificationsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!notificationsRef.current?.contains(e.target as Node)) setIsNotificationsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsNotificationsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isNotificationsOpen]);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);

  // Listen for open-command-palette event from global shortcut
  useEffect(() => {
    const handleOpen = () => setIsCommandPaletteOpen(true);
    window.addEventListener('open-command-palette', handleOpen);
    return () => window.removeEventListener('open-command-palette', handleOpen);
  }, []);

  // Poll for unread count & listen for real-time refresh events
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let askedAt = 0;
    const fetchCount = async () => {
      askedAt = Date.now();
      try {
        const res = await api.notifications.getUnreadCount();
        if (mounted) setUnreadCount(res.unreadCount);
      } catch {
        // ignore
      }
    };
    fetchCount();
    const interval = setInterval(() => {
      const hidden = document.visibilityState === 'hidden';
      const sinceLastMs = Date.now() - askedAt;
      if (shouldPollUnread({ hidden, live: isLiveStreamOpen(), sinceLastMs })) void fetchCount();
    }, UNREAD_POLL_MS);
    const handleRefresh = () => fetchCount();
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, handleRefresh);
    return () => {
      mounted = false;
      clearInterval(interval);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, handleRefresh);
    };
  }, [user]);

  // Fetch full notifications list when opened, and again on a live update while it stays open
  useEffect(() => {
    if (!isNotificationsOpen || !user) return;
    const loadList = (showLoading: boolean) => {
      if (showLoading) setIsLoadingNotifications(true);
      api.notifications
        .list({ limit: 8 })
        .then((res) => {
          setNotifications(res.items);
          setUnreadCount(res.unreadCount);
        })
        .catch(() => {})
        .finally(() => setIsLoadingNotifications(false));
    };
    loadList(true);
    const onChange = () => loadList(false);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChange);
  }, [isNotificationsOpen, user]);

  const handleMarkAllRead = async () => {
    try {
      await api.notifications.markAllRead();
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, readAt: new Date().toISOString() })));
    } catch {
      // ignore
    }
  };

  const handleNotificationClick = async (item: AppNotificationItem) => {
    const isRead = Boolean(item.readAt);
    if (!isRead) {
      try {
        await api.notifications.markRead(item.id);
        setUnreadCount((prev) => Math.max(0, prev - 1));
        setNotifications((prev) =>
          prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)),
        );
      } catch {
        // ignore
      }
    }
    setIsNotificationsOpen(false);
    if (item.href) {
      router.push(item.href);
    }
  };

  // Generate breadcrumb items from pathname if no custom breadcrumbs provided
  const pathSegments = pathname.split('/').filter(Boolean);
  const autoBreadcrumbs = pathSegments.flatMap((segment, index) => {
    const url = `/${pathSegments.slice(0, index + 1).join('/')}`;
    // Path prefixes that are not pages themselves (only their [id] children are): no crumb, so no 404 link.
    if (NON_PAGE_PREFIXES.has(url)) return [];
    let label = segment;

    // Friendly labels
    const routeMap: Record<string, string> = {
      dashboard: t('nav.dashboard', 'لوحة التحكم'),
      players: t('nav.players', 'اللاعبين'),
      groups: t('nav.groups', 'المجموعات'),
      evaluations: t('nav.evaluations', 'التقييمات'),
      sessions: t('nav.sessions', 'الحصص'),
      attendance: locale === 'ar' ? 'الحضور' : 'Attendance',
      quick: locale === 'ar' ? 'تسجيل سريع' : 'Quick Attendance',
      branch: locale === 'ar' ? 'الحضور السريع' : 'Quick Attendance',
      requests: locale === 'ar' ? 'طلبات التعديل' : 'Change requests',
      sheets: locale === 'ar' ? 'كشف الحضور' : 'Attendance sheet',
      scanner: t('nav.scanner', 'ماسح QR'),
      reports: t('nav.reports', 'التقارير'),
      finance: locale === 'ar' ? 'المالية' : 'Finance',
      branches: t('nav.branches', 'الفروع'),
      settings: t('nav.settings', 'الإعدادات'),
      platform: t('nav.platformAdmin', 'إدارة المنصة'),
      player: t('nav.playerPortal', 'بوابة اللاعب'),
      guardian: t('nav.guardianPortal', 'بوابة ولي الأمر'),
      coach: t('nav.coachWorkspace', 'مساحة المدرب'),
      account: locale === 'ar' ? 'حسابي' : 'Account',
      statement: locale === 'ar' ? 'حسابي المالي' : 'My pay & expenses',
      new: locale === 'ar' ? 'إضافة جديد' : 'New',
      import: locale === 'ar' ? 'رفع من إكسيل' : 'Import',
    };

    if (routeMap[segment]) {
      label = routeMap[segment];
    } else if (segment.length > 20) {
      label = locale === 'ar' ? 'تفاصيل السجل' : 'Details';
    }

    return [{ url, label }];
  });

  const roleLabels: Record<string, string> = {
    OWNER: locale === 'ar' ? 'مالك الأكاديمية' : 'Owner',
    MANAGER: locale === 'ar' ? 'إداري' : 'Admin',
    BRANCH_MANAGER: locale === 'ar' ? 'مدير فرع' : 'Branch Manager',
    COACH: locale === 'ar' ? 'مدرب معتمد' : 'Coach',
    RECEPTIONIST: locale === 'ar' ? 'استقبال' : 'Receptionist',
    ACCOUNTANT: locale === 'ar' ? 'محاسب' : 'Accountant',
    VIEWER: locale === 'ar' ? 'مراقب' : 'Viewer',
  };

  const isSuperAdmin = Boolean(user?.isPlatformSuperAdmin || user?.isPlatformOwner);
  const dashboardLabel = t('nav.dashboard', 'لوحة التحكم');
  const isDashboardPage = pathname === '/dashboard';

  const effectiveBreadcrumbs =
    customBreadcrumbs && customBreadcrumbs.length > 0
      ? customBreadcrumbs.map((c) => ({
          label: c.label,
          url: c.href || '',
        }))
      : autoBreadcrumbs;

  // Filter out any redundant root breadcrumb (e.g. '/' or '/dashboard')
  // since Dashboard is anchored as the root of the trail.
  const cleanBreadcrumbs = effectiveBreadcrumbs.filter((crumb, idx) => {
    if (
      idx === 0 &&
      (crumb.url === '/' ||
        crumb.url === '/dashboard' ||
        crumb.label.toLowerCase() === 'home' ||
        crumb.label.toLowerCase() === 'dashboard' ||
        crumb.label === 'الرئيسية' ||
        crumb.label === 'لوحة التحكم' ||
        crumb.label === dashboardLabel)
    ) {
      return false;
    }
    return true;
  });

  return (
    <>
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
      />

      <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-(--border-app) bg-[var(--bg-base)]/85 px-3 backdrop-blur-md sm:px-6 transition-colors">
        {/* Left / Start: Mobile Menu Toggle & Contextual Breadcrumbs */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobile}
            className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-(--border-app) text-(--text-main) hover:bg-[var(--bg-surface)] transition-colors"
            aria-label={t('common.menu', 'القائمة')}
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* On phones the menu is closed, so the academy's logo stays in sight here. */}
          {academy && (
            <Link
              href={portalHome(academy.portal)}
              aria-label={academy.name}
              className="shrink-0 sm:hidden max-[379px]:hidden"
            >
              <AcademyMark name={academy.name} logoUrl={academy.logoUrl} />
            </Link>
          )}

          {/* Breadcrumb Path: Anchored at Dashboard */}
          <nav
            aria-label="Breadcrumb"
            className="hidden sm:flex items-center gap-1.5 text-xs text-(--text-muted) truncate"
          >
            {isDashboardPage ? (
              <span className="font-semibold text-(--text-main) truncate max-w-[180px]">
                {dashboardLabel}
              </span>
            ) : (
              <>
                <Link
                  href="/dashboard"
                  className="hover:text-(--text-main) transition-colors font-medium flex items-center gap-1"
                >
                  {dashboardLabel}
                </Link>
                {cleanBreadcrumbs.map((crumb, idx) => {
                  const isLast = idx === cleanBreadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.label}-${idx}`}>
                      <ChevronRight
                        className={`h-3 w-3 text-(--text-muted) shrink-0 ${isRtl ? 'rotate-180' : ''}`}
                      />
                      {isLast || !crumb.url ? (
                        <span className="font-semibold text-(--text-main) truncate max-w-[150px]">
                          {crumb.label}
                        </span>
                      ) : (
                        <Link
                          href={crumb.url}
                          className="hover:text-(--text-main) transition-colors truncate max-w-[120px]"
                        >
                          {crumb.label}
                        </Link>
                      )}
                    </React.Fragment>
                  );
                })}
              </>
            )}
          </nav>
        </div>

        {/* Right / End: Global Controls (Search, Academy, Notifications, Locale, Theme, Profile) */}
        <div className="flex items-center gap-1.5 sm:gap-3">
          {showQuickAttendance && (
            <Link
              href="/attendance/branch"
              id="topbar-quick-attendance"
              aria-label={locale === 'ar' ? 'الحضور السريع' : 'Quick attendance'}
              className="flex h-9 items-center gap-1 sm:gap-1.5 rounded-xl bg-emerald-600 px-2 sm:px-3 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition-colors"
            >
              <Zap className="h-4 w-4" />
              <span className="sm:hidden">{locale === 'ar' ? 'حضور' : 'Attend'}</span>
              <span className="hidden sm:inline">
                {locale === 'ar' ? 'الحضور السريع' : 'Quick attendance'}
              </span>
            </Link>
          )}

          {/* Quick Search Trigger */}
          <button
            type="button"
            onClick={() => setIsCommandPaletteOpen(true)}
            className="hidden md:flex items-center gap-2 rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-(--text-muted) hover:border-(--accent-primary)/50 hover:text-(--text-main) transition-all shadow-sm"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="text-[11px]">{t('common.searchPlaceholder', 'بحث سريع...')}</span>
            <kbd className="hidden lg:inline-flex items-center rounded bg-(--bg-surface-subtle) px-1.5 py-0.5 text-[9px] font-mono text-(--text-muted) border border-(--border-subtle)">
              Ctrl K
            </kbd>
          </button>

          {/* Notifications Icon with Real Badge */}
          <div className="relative" ref={notificationsRef}>
            <button
              type="button"
              onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
              aria-expanded={isNotificationsOpen}
              aria-haspopup="true"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] text-(--text-muted) hover:border-(--accent-primary)/50 hover:text-(--text-main) transition-colors shadow-sm"
              aria-label={t('common.notifications', 'الإشعارات')}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -end-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-(--accent-primary) text-[9px] font-bold text-(--accent-primary-fg) shadow-xs">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {isNotificationsOpen && (
              <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:end-4 sm:w-96 rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-3 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between pb-2 border-b border-(--border-subtle)">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-(--text-main)">
                      {t('common.notifications', 'الإشعارات')}
                    </span>
                    {unreadCount > 0 && (
                      <span className="rounded-full bg-(--badge-bg) px-2 py-0.5 text-[10px] font-bold text-(--badge-fg) border border-(--badge-border)">
                        {unreadCount} {locale === 'ar' ? 'جديد' : 'New'}
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="text-[10px] text-[var(--accent-primary)] hover:opacity-80 font-medium flex items-center gap-1"
                    >
                      <CheckCheck className="w-3 h-3" />
                      {locale === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
                    </button>
                  )}
                </div>

                <div className="mt-2">
                  <PushNotificationsCard ar={locale === 'ar'} variant="bell" />
                </div>
                <div className="mt-2 space-y-1.5 max-h-[min(350px,calc(100dvh-11rem))] overflow-y-auto overscroll-contain">
                  {isLoadingNotifications ? (
                    <NotificationListSkeleton count={4} />
                  ) : notifications.length === 0 ? (
                    <div className="py-8 text-center text-xs text-(--text-muted)">
                      {locale === 'ar' ? 'لا توجد إشعارات حالياً' : 'No notifications yet'}
                    </div>
                  ) : (
                    notifications.map((item) => {
                      const isRead = Boolean(item.readAt);
                      return (
                        <button
                          type="button"
                          key={item.id}
                          onClick={() => void handleNotificationClick(item)}
                          className={`block w-full text-start rounded-xl p-2.5 text-xs space-y-1 cursor-pointer transition-colors ${
                            !isRead
                              ? 'bg-(--accent-primary)/10 border border-[var(--accent-primary)]/20'
                              : 'bg-(--bg-surface-subtle) hover:bg-(--bg-surface-subtle)/80'
                          }`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="font-bold text-[11px] text-(--text-main) leading-tight">
                              {localizeNotification(item, locale === 'ar' ? 'ar' : 'en').title}
                            </span>
                            {!isRead && (
                              <span className="h-1.5 w-1.5 rounded-full bg-(--accent-primary) shrink-0 mt-1" />
                            )}
                          </span>
                          <span className="block text-[10px] text-(--text-muted) leading-relaxed">
                            {localizeNotification(item, locale === 'ar' ? 'ar' : 'en').body}
                          </span>
                          <span className="block text-[9px] text-(--text-muted)/70 pt-0.5">
                            {new Date(item.createdAt).toLocaleDateString(
                              locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US',
                              {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              },
                            )}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Language & Theme Controls */}
          <div className="flex items-center gap-1 border-s border-e border-(--border-app) px-2">
            <LocaleToggle />
            <ThemeToggle />
          </div>

          {/* User Profile Pill / Dropdown */}
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsProfileOpen(!isProfileOpen)}
                className="flex items-center gap-2 rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-1.5 ps-2 text-xs text-(--text-main) hover:border-(--accent-primary)/50 transition-all shadow-sm"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-linear-to-tr from-(--brand-mark-from) to-(--brand-mark-to) text-[11px] font-bold text-white shadow-inner">
                  {user.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="hidden sm:flex flex-col text-start">
                  <span className="font-bold text-[11px] text-(--text-main) max-w-[90px] truncate leading-tight">
                    {user.name}
                  </span>
                  <span className="text-[9px] text-(--text-muted)">
                    {isSuperAdmin
                      ? locale === 'ar'
                        ? 'أدمن المنصة'
                        : 'Super Admin'
                      : activeTenant?.role
                        ? roleLabels[activeTenant.role] || activeTenant.role
                        : ''}
                  </span>
                </div>
                <ChevronDown className="hidden h-3 w-3 text-(--text-muted) sm:block" />
              </button>

              {isProfileOpen && (
                <div className="absolute end-0 mt-2 w-56 rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-2 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-2.5 py-2 border-b border-(--border-subtle)">
                    <div className="font-bold text-xs text-(--text-main) truncate">{user.name}</div>
                    <div className="text-[10px] text-(--text-muted) truncate">{user.email}</div>
                    {isSuperAdmin && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-500 border border-amber-500/30">
                        <ShieldAlert className="h-2.5 w-2.5" />
                        {locale === 'ar' ? 'مشرف المنصة العام' : 'Super Admin'}
                      </span>
                    )}
                  </div>

                  <div className="mt-1 space-y-1">
                    <Link
                      href="/account"
                      onClick={() => setIsProfileOpen(false)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-(--text-main) hover:bg-(--bg-surface-subtle) transition-colors"
                    >
                      <User className="h-3.5 w-3.5 text-(--text-muted)" />
                      <span>{locale === 'ar' ? 'حسابي الشخصي' : 'My Account'}</span>
                    </Link>

                    <button
                      type="button"
                      onClick={async () => {
                        setIsProfileOpen(false);
                        await logout();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-rose-400 hover:bg-rose-500/10 transition-colors"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>{t('common.logout', 'تسجيل الخروج')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-xl border border-(--border-app) px-3 py-1.5 text-xs font-semibold text-(--text-main) hover:border-[var(--accent-primary)] hover:text-(--accent-primary) transition-all"
              >
                {t('common.login', 'تسجيل الدخول')}
              </Link>
              <Link
                href="/register"
                className="flex items-center gap-1.5 rounded-xl bg-(--accent-primary) px-3 py-1.5 text-xs font-bold text-(--accent-primary-fg) shadow-sm hover:brightness-110 transition-all"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('common.register', 'تسجيل جديد')}</span>
              </Link>
            </div>
          )}
        </div>
      </header>
    </>
  );
}

export default Topbar;
