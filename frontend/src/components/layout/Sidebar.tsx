'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { Permission } from '@academy/shared';
import { canAll, canAny } from '@/lib/auth/permissions';
import { SportexusLogo } from '../brand/SportexusLogo';
import { portalHome, useAcademyIdentity } from '@/features/branding/brand-context';
import { AcademyMark } from '@/features/branding/components/AcademyMark';
import { AcademySwitcher } from './AcademySwitcher';
import {
  LayoutDashboard,
  Users,
  Layers,
  Award,
  CalendarCheck,
  BarChart3,
  ClipboardCheck,
  Zap,
  HandCoins,
  Megaphone,
  GitBranch,
  Settings,
  ChevronLeft,
  ChevronRight,
  User as UserIcon,
  HeartHandshake,
  LogOut,
  Building2,
  X,
  Wallet,
  Inbox,
  Database,
  Crown,
  ShieldCheck,
  ShieldAlert,
  Activity,
  UserPlus,
} from 'lucide-react';

interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  badge?: string;
  id: string;
  /** Shown only to users holding at least one of these permissions (lib/auth/permissions.ts). */
  anyOf?: readonly Permission[];
  /** Shown only to users holding all of these permissions (same rule as the page's PAGE_ACCESS). */
  allOf?: readonly Permission[];
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

const SIDEBAR_COLLAPSED_KEY = 'academy_sidebar_collapsed';

/**
 * Every page renders its own AppShell, so the sidebar mounts again on each navigation. These survive the remount
 * (module scope lives as long as the tab) so the menu keeps its scroll position and width instead of jumping back to
 * the top and flashing open (owner request 2026-11-30).
 */
let rememberedScrollTop = 0;
let rememberedCollapsed: boolean | null = null;

function readCollapsedPreference(): boolean {
  if (rememberedCollapsed !== null) return rememberedCollapsed;
  try {
    rememberedCollapsed = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    rememberedCollapsed = false;
  }
  return rememberedCollapsed;
}

export function Sidebar({ isMobileOpen = false, onCloseMobile }: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get('tab') || 'academies';
  const { user, activeTenant, memberships, logout } = useAuth();
  const academy = useAcademyIdentity();
  const { t, locale, isRtl } = useLocale();

  // Server render and the very first client render start expanded; later mounts reuse the remembered value at once.
  const [isCollapsed, setIsCollapsed] = useState(() => rememberedCollapsed ?? false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname, searchParams]);

  useEffect(() => {
    setIsCollapsed(readCollapsedPreference());
  }, []);

  const restoreScroll = useCallback((element: HTMLDivElement | null) => {
    if (element) element.scrollTop = rememberedScrollTop;
  }, []);
  const rememberScroll = (event: React.UIEvent<HTMLDivElement>) => {
    rememberedScrollTop = event.currentTarget.scrollTop;
  };

  const toggleCollapsed = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    rememberedCollapsed = next;
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
    } catch {
      // Storage access ignored
    }
  };

  const isSuperAdmin = Boolean(user?.isPlatformSuperAdmin || user?.isPlatformOwner);
  const isCoach = activeTenant?.role === 'COACH';
  // Academy members of any role (incl. VIEWER) get the academy menu; what each item shows follows the permission
  // matrix, so nobody sees a page their role cannot use. The API enforces the same permissions.
  const isAcademyMember = Boolean(activeTenant && activeTenant.status === 'ACTIVE');
  const hasPlayerProfile = Boolean(user?.hasPlayerProfile);
  const hasGuardianProfile = Boolean(user?.hasGuardianProfile);
  const visible = (item: NavItem) =>
    (!item.anyOf || canAny(user, activeTenant, item.anyOf)) &&
    (!item.allOf || canAll(user, activeTenant, item.allOf));

  // Role labels
  const roleLabels: Record<string, string> = {
    OWNER: locale === 'ar' ? 'مالك الأكاديمية' : 'Academy Owner',
    MANAGER: locale === 'ar' ? 'إداري' : 'Admin',
    BRANCH_MANAGER: locale === 'ar' ? 'مدير فرع' : 'Branch Manager',
    COACH: locale === 'ar' ? 'مدرب معتمد' : 'Coach',
    RECEPTIONIST: locale === 'ar' ? 'استقبال' : 'Receptionist',
    ACCOUNTANT: locale === 'ar' ? 'محاسب' : 'Accountant',
    VIEWER: locale === 'ar' ? 'مراقب' : 'Viewer',
  };

  // Build role-specific navigation sections
  const sections: NavSection[] = [];
  const pushSection = (title: string, items: NavItem[]) => {
    const shown = items.filter(visible);
    if (shown.length > 0) sections.push({ title, items: shown });
  };

  // Overview first: the coach workspace for coaches, the dashboard for everyone else in the academy.
  if (isSuperAdmin || (isAcademyMember && !isCoach)) {
    pushSection(locale === 'ar' ? 'نظرة عامة' : 'Overview', [
      {
        href: '/dashboard',
        label: t('nav.dashboard', 'لوحة التحكم'),
        icon: LayoutDashboard,
        id: 'sidebar-nav-dashboard',
      },
    ]);
  }
  if (isCoach) {
    pushSection(locale === 'ar' ? 'المساحة التدريبية' : 'Coach Operations', [
      {
        href: '/coach',
        label: t('nav.coachWorkspace', 'مساحة المدرب'),
        icon: LayoutDashboard,
        id: 'sidebar-nav-coach-workspace',
      },
    ]);
  }

  if (isSuperAdmin) {
    pushSection(locale === 'ar' ? 'إدارة المنصة المركزية' : 'Platform Operations', [
      {
        href: '/platform?tab=academies',
        label: locale === 'ar' ? 'سجل الأكاديميات' : 'Academies Registry',
        icon: Building2,
        id: 'sidebar-nav-platform-academies',
      },
      {
        href: '/platform?tab=applications',
        label: locale === 'ar' ? 'طلبات التأسيس' : 'Applications',
        icon: Inbox,
        id: 'sidebar-nav-platform-applications',
      },
      {
        href: '/platform?tab=users',
        label: locale === 'ar' ? 'المستخدمين والجلسات' : 'Users & Sessions',
        icon: Users,
        id: 'sidebar-nav-platform-users',
      },
      {
        href: '/platform?tab=plans',
        label: locale === 'ar' ? 'باقات الاشتراك (SaaS)' : 'SaaS Plans',
        icon: Layers,
        id: 'sidebar-nav-platform-plans',
      },
      {
        href: '/platform?tab=announcements',
        label: locale === 'ar' ? 'الإعلانات والعروض' : 'Announcements & Offers',
        icon: Megaphone,
        id: 'sidebar-nav-platform-announcements',
      },
      {
        href: '/platform?tab=payouts',
        label: locale === 'ar' ? 'تحويلات الأكاديميات' : 'Academy Payouts',
        icon: Wallet,
        id: 'sidebar-nav-platform-payouts',
      },
      {
        href: '/platform?tab=storage',
        label: locale === 'ar' ? 'التخزين والبيانات' : 'Storage & Lifecycle',
        icon: Database,
        id: 'sidebar-nav-platform-storage',
      },
      {
        href: '/platform?tab=coowner',
        label: locale === 'ar' ? 'ملكية المنصة والشركاء' : 'Platform Ownership',
        icon: Crown,
        id: 'sidebar-nav-platform-coowner',
      },
      {
        href: '/platform?tab=governance',
        label: locale === 'ar' ? 'حوكمة النظام المركزي' : 'Governance',
        icon: ShieldCheck,
        id: 'sidebar-nav-platform-governance',
      },
      {
        href: '/platform?tab=security',
        label: locale === 'ar' ? 'الأمان والحماية' : 'Platform Security',
        icon: ShieldAlert,
        id: 'sidebar-nav-platform-security',
      },
      {
        href: '/platform?tab=audit',
        label: locale === 'ar' ? 'سجلات المراجعة' : 'Audit Logs',
        icon: Activity,
        id: 'sidebar-nav-platform-audit',
      },
    ]);
  }

  if (isAcademyMember) {
    pushSection(t('common.athletics', 'اللاعبين والفرق'), [
      {
        href: '/players',
        label: t('nav.players', 'اللاعبين والناشئين'),
        icon: Users,
        id: 'sidebar-nav-players',
        anyOf: [Permission.PLAYERS_READ],
      },
      {
        href: '/groups',
        label: t('nav.groups', 'المجموعات التدريبية'),
        icon: Layers,
        id: 'sidebar-nav-groups',
        anyOf: [Permission.GROUPS_READ],
      },
      {
        href: '/evaluations',
        label: t('nav.evaluations', 'تقييمات الأداء'),
        icon: Award,
        id: 'sidebar-nav-evaluations',
        anyOf: [Permission.EVALUATIONS_READ],
      },
    ]);

    pushSection(t('common.operations', 'العمليات والتشغيل'), [
      {
        href: '/sessions',
        label: t('nav.sessions', 'الحصص التدريبية'),
        icon: CalendarCheck,
        id: 'sidebar-nav-sessions',
        anyOf: [Permission.SESSIONS_READ],
      },
      {
        // Branch-wide quick attendance (owner decision 2026-12-28): every player of the branch, split by group on finish.
        href: '/attendance/branch',
        label: locale === 'ar' ? 'الحضور السريع' : 'Quick attendance',
        icon: Zap,
        id: 'sidebar-nav-quick-attendance',
        anyOf: [Permission.ATTENDANCE_MARK],
      },
      {
        // QR is inside quick attendance now (owner decision 2026-12-28); closed sessions change through requests.
        href: '/attendance/requests',
        label: locale === 'ar' ? 'طلبات تعديل الحضور' : 'Attendance change requests',
        icon: ClipboardCheck,
        id: 'sidebar-nav-attendance-requests',
        anyOf: [Permission.ATTENDANCE_MARK],
      },
      {
        // One reports entry (owner decision 2026-11-28): branch reports; per-player attendance details open from there.
        href: '/reports',
        label: locale === 'ar' ? 'التقارير' : 'Reports',
        icon: BarChart3,
        id: 'sidebar-nav-reports',
        anyOf: [Permission.REPORTS_READ],
      },
      {
        href: '/branches',
        label: t('nav.branches', 'الفروع والملاعب'),
        icon: GitBranch,
        id: 'sidebar-nav-branches',
        anyOf: [Permission.BRANCHES_READ],
      },
      {
        href: '/finance',
        label: t('finance.title', 'العمليات المالية والاشتراكات'),
        icon: Wallet,
        id: 'sidebar-nav-finance',
        // The owner sees the whole page; an admin only the subscriptions part (owner decision 2026-12-30).
        anyOf: [Permission.PAYMENTS_READ, Permission.SUBSCRIPTIONS_MANAGE],
      },
      {
        // Everyone who works in the academy sees his own pay and expenses (owner decision 2026-12-31).
        href: '/account/statement',
        label: locale === 'ar' ? 'حسابي المالي' : 'My account',
        icon: HandCoins,
        id: 'sidebar-nav-my-account',
      },
    ]);

    if (!isCoach) {
      pushSection(t('common.administration', 'الإدارة والنظام'), [
        {
          // Owner decision 2026-11-29: adding staff is one clear entry for the owner and admins.
          href: '/settings?tab=staff',
          label: locale === 'ar' ? 'الموظفين' : 'Staff',
          icon: UserPlus,
          id: 'sidebar-nav-staff',
          anyOf: [Permission.STAFF_MANAGE],
        },
        {
          href: '/settings',
          label: t('nav.settings', 'الإعدادات العامة'),
          icon: Settings,
          id: 'sidebar-nav-settings',
        },
      ]);
    }
  }

  // Cross-role portals for players and guardians
  const portalItems: NavItem[] = [];
  if (hasPlayerProfile) {
    portalItems.push({
      href: '/player',
      label: t('nav.playerPortal', 'بوابة اللاعب'),
      icon: UserIcon,
      id: 'sidebar-nav-player-portal',
    });
  }
  if (hasGuardianProfile) {
    portalItems.push({
      href: '/guardian',
      label: t('nav.guardianPortal', 'بوابة ولي الأمر'),
      icon: HeartHandshake,
      id: 'sidebar-nav-guardian-portal',
    });
  }

  if (portalItems.length > 0) {
    sections.push({
      title: locale === 'ar' ? 'البوابات المخصصة' : 'Member Portals',
      items: portalItems,
    });
  }

  const CollapseIcon = isRtl
    ? isCollapsed
      ? ChevronLeft
      : ChevronRight
    : isCollapsed
      ? ChevronRight
      : ChevronLeft;

  const sidebarContent = (
    <div
      ref={restoreScroll}
      onScroll={rememberScroll}
      className="flex h-full flex-col justify-between overflow-y-auto overflow-x-hidden bg-(--bg-surface) border-e border-(--border-app) transition-all duration-300"
    >
      {/* Brand & Topbar */}
      <div>
        <div
          className={`flex h-16 items-center border-b border-(--border-app) px-4 ${
            isCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div onClick={onCloseMobile} className="min-w-0 overflow-hidden">
            {academy ? (
              // Inside an academy the app carries the academy's own name and logo (owner request 2026-12-30).
              <Link
                href={portalHome(academy.portal)}
                aria-label={academy.name}
                title={academy.name}
                className="flex items-center gap-2.5 no-underline"
              >
                <AcademyMark name={academy.name} logoUrl={academy.logoUrl} />
                {!isCollapsed && (
                  <span className="min-w-0">
                    <bdi className="block truncate text-sm font-extrabold text-(--text-main)">
                      {academy.name}
                    </bdi>
                    <span className="block truncate text-[10px] text-(--text-muted)">
                      {academy.portal
                        ? academy.portal === 'PLAYER'
                          ? locale === 'ar'
                            ? 'بوابة اللاعب'
                            : 'Player Portal'
                          : locale === 'ar'
                            ? 'بوابة ولي الأمر'
                            : 'Guardian Portal'
                        : activeTenant?.platformView
                          ? locale === 'ar'
                            ? 'إدارة المنصة'
                            : 'Platform'
                          : activeTenant
                            ? roleLabels[activeTenant.role] || activeTenant.role
                            : ''}
                    </span>
                  </span>
                )}
              </Link>
            ) : (
              <SportexusLogo
                variant={isCollapsed ? 'symbol' : 'full'}
                href="/dashboard"
                size="sm"
              />
            )}
          </div>

          {/* Mobile close button */}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden rounded-lg p-1.5 text-(--text-muted) hover:bg-(--bg-surface-subtle) hover:text-(--text-main) transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Shown only to those with another academy to go to: members of several, and platform staff, who can open any
            (owner decision 2026-11-28). Everyone else sees just their academy, in the header above. */}
        {!isCollapsed && (memberships.length > 1 || isSuperAdmin) && (
          <AcademySwitcher locale={locale} roleLabels={roleLabels} />
        )}

        {/* Navigation Groups */}
        <nav className="p-3 space-y-5">
          {sections.map((section, idx) => (
            <div key={idx} className="space-y-1">
              {!isCollapsed && section.title && (
                <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-(--text-muted) opacity-80">
                  {section.title}
                </div>
              )}
              {section.items.map((item) => {
                const [hrefPath, hrefQuery] = item.href.split('?');
                const hrefTab = new URLSearchParams(hrefQuery ?? '').get('tab');
                const pageTab = searchParams.get('tab');
                // A page opened on a tab that has its own entry (settings → staff) lights that entry only.
                const tabHasOwnEntry = sections.some((sec) =>
                  sec.items.some((other) => other.href === `${pathname}?tab=${pageTab}`),
                );
                const isNavActive =
                  pathname !== '/platform' && hrefTab
                    ? pathname === hrefPath && pageTab === hrefTab
                    : pathname !== '/platform' && pathname === item.href && tabHasOwnEntry
                      ? false
                      : pathname === '/platform' && item.href.startsWith('/platform')
                        ? item.href.includes(`tab=${currentTab}`) ||
                          (item.href === '/platform' && currentTab === 'academies')
                        : pathname === item.href ||
                          (!item.href.includes('?') &&
                            item.href !== '/dashboard' &&
                            item.href !== '/' &&
                            item.href !== '/platform' &&
                            pathname.startsWith(item.href));
                const isPending = pendingHref === item.href;
                const isActive = isPending || isNavActive;
                const IconComponent = item.icon;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    id={item.id}
                    aria-current={isNavActive ? 'page' : undefined}
                    prefetch={true}
                    scroll={false}
                    onClick={() => {
                      if (!isNavActive) {
                        setPendingHref(item.href);
                      }
                      if (onCloseMobile) {
                        onCloseMobile();
                      }
                    }}
                    title={isCollapsed ? item.label : undefined}
                    className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-(--accent-primary) text-(--accent-primary-fg) font-bold shadow-sm'
                        : 'text-(--text-main) hover:bg-(--bg-surface-subtle) hover:text-(--accent-primary)'
                    } ${isCollapsed ? 'justify-center px-2' : ''} ${isPending ? 'opacity-90 ring-2 ring-(--accent-primary)/40 ring-offset-1' : ''}`}
                  >
                    <IconComponent
                      className={`h-4 w-4 shrink-0 transition-transform group-hover:scale-110 ${
                        isActive
                          ? 'text-(--accent-primary-fg)'
                          : 'text-(--text-muted) group-hover:text-(--accent-primary)'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="truncate flex-1 text-[12px]">{item.label}</span>
                    )}
                    {!isCollapsed && item.badge && (
                      <span className="rounded-full bg-(--badge-bg) px-2 py-0.5 text-[9px] font-extrabold text-(--badge-fg) border border-(--badge-border)">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Footer Controls: Collapse Toggle Above, User Card & Logout At Very Bottom */}
      <div className="p-3 border-t border-(--border-app) space-y-2">
        {/* Desktop Collapse Toggle - Placed above the user/logout row */}
        <div
          className={`hidden lg:flex items-center ${isCollapsed ? 'justify-center' : 'justify-end'} pb-0.5`}
        >
          <button
            type="button"
            onClick={toggleCollapsed}
            title={isCollapsed ? t('common.expand') : t('common.collapse')}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-(--border-subtle) text-(--text-muted) hover:bg-(--bg-surface-subtle) hover:text-(--text-main) transition-colors cursor-pointer"
          >
            <CollapseIcon className="h-4 w-4" />
          </button>
        </div>

        {/* User Card with Logout Button at the bottom */}
        {user ? (
          <div
            className={`flex items-center gap-2.5 rounded-xl bg-(--bg-surface-subtle) p-2 ${
              isCollapsed ? 'justify-center' : 'justify-between'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-(--brand-mark-from) to-(--brand-mark-to) text-xs font-bold text-white shadow-inner">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
              {!isCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-(--text-main) truncate">{user.name}</div>
                  <div className="text-[10px] text-(--text-muted) truncate">{user.email}</div>
                </div>
              )}
            </div>

            {!isCollapsed && (
              <button
                type="button"
                onClick={() => void logout()}
                title={t('common.logout')}
                className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Link
              href="/login"
              onClick={onCloseMobile}
              className="flex w-full items-center justify-center rounded-xl border border-(--border-app) px-3 py-2 text-xs font-semibold text-(--text-main) hover:border-(--accent-primary) hover:text-(--accent-primary) transition-all"
            >
              {t('common.login')}
            </Link>
          </div>
        )}

        {academy && !isCollapsed && (
          <p className="text-center text-[10px] text-(--text-muted)">
            {locale === 'ar' ? 'يعمل على منصة سبورتكسس' : 'Powered by Sportexus'}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 z-40 transition-all duration-300 ${
          isCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Backdrop & Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
            onClick={onCloseMobile}
          />

          {/* Drawer content */}
          <div
            className={`fixed inset-y-0 ${
              isRtl ? 'right-0' : 'left-0'
            } w-72 max-w-[85vw] shadow-2xl z-50 animate-in slide-in-from-${
              isRtl ? 'right' : 'left'
            } duration-200`}
          >
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}

export default Sidebar;
