'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { Permission } from '@academy/shared';
import type { AccessRule } from '@/lib/auth/access-rules';
import { can } from '@/lib/auth/permissions';
import { ExportPlayersButton } from '@/features/players/components/ExportPlayersButton';
import { usePlayersList } from '@/features/players/hooks/usePlayersList';
import { canViewSensitivePlayerData } from '@/features/players/player-permissions';
import { useLocale } from '@/contexts/locale-context';
import { AppShell } from '../../components/layout/AppShell';
import { PageHeader, StatusBadge } from '../../components/ui';
import { PageSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { PlayerJoinRequestsTab } from '../../components/dashboard/PlayerJoinRequestsTab';
import type { PlayerStatus } from '@academy/shared';
import {
  Users,
  Search,
  UserPlus,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  Phone,
  ChevronLeft,
  ChevronRight,
  User,
  X,
  Inbox,
} from 'lucide-react';

/** Who may open this page (permission matrix; the API enforces the same permissions). */
const PAGE_ACCESS: AccessRule = { anyOf: [Permission.PLAYERS_READ] };

function PlayersPageContent() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab') === 'applications' ? 'applications' : 'roster';
  const { user, activeTenant, isLoading } = useAuth();
  const canCreatePlayers = can(user, activeTenant, Permission.PLAYERS_CREATE);
  // F22: UI mirrors the server rule (API already omits the value for these roles).
  const canViewSensitive = canViewSensitivePlayerData(activeTenant?.role);
  const { t, locale, isRtl } = useLocale();

  const [activeTab, setActiveTab] = useState<'roster' | 'applications'>(requestedTab);
  useAccessGuard(PAGE_ACCESS);

  const list = usePlayersList(
    locale === 'ar' ? 'فشل تحميل قائمة اللاعبين' : 'Failed to load players',
  );
  const { players, branches, total, page, totalPages, isFetching, filters, setFilter } = list;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    list.submitSearch();
  };

  if (isLoading) {
    return (
      <AppShell>
        <PageSkeleton variant="table" hasFilters />
      </AppShell>
    );
  }

  if (!user) return null;

  const PrevIcon = isRtl ? ChevronRight : ChevronLeft;
  const NextIcon = isRtl ? ChevronLeft : ChevronRight;

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Page Header */}
        <PageHeader
          title={t('nav.players', 'اللاعبين والناشئين')}
          description={
            locale === 'ar'
              ? `إدارة سجلات اللاعبين، الفروع المقيدين بها، وبطاقات العضوية (${total} لاعب)`
              : `Manage athlete rosters, branch enrollments, and membership cards (${total} athletes)`
          }
          actions={
            canCreatePlayers && (
              <>
                <ExportPlayersButton filters={filters} locale={locale === 'ar' ? 'ar' : 'en'} />
                <Link
                  href="/players/import"
                  id="btn-import-players"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-(--border-app) bg-[var(--bg-surface)] px-4 py-2.5 text-xs font-bold text-(--text-main) hover:border-[var(--accent-primary)] transition-colors"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>{locale === 'ar' ? 'رفع من إكسيل' : 'Import from Excel'}</span>
                </Link>
                <Link
                  href="/players/new"
                  id="btn-register-new-player"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-(--accent-primary) to-(--accent-gradient-to) px-4 py-2.5 text-xs font-bold text-(--accent-primary-fg) shadow-md shadow-(color:--accent-primary)/20 hover:brightness-110 transition-all"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{locale === 'ar' ? 'تسجيل لاعب جديد' : 'Enroll New Player'}</span>
                </Link>
              </>
            )
          }
        />

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-(--border-subtle) overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveTab('roster')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors border-b-2 whitespace-nowrap ${
              activeTab === 'roster'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--bg-surface)]'
                : 'border-transparent text-(--text-muted) hover:text-(--text-main)'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{locale === 'ar' ? 'سجل اللاعبين المعتمدين' : 'Active Player Roster'}</span>
            <span className="px-1.5 py-0.2 rounded-full text-xs bg-(--badge-bg) font-mono">
              {total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('applications')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors border-b-2 whitespace-nowrap ${
              activeTab === 'applications'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--bg-surface)]'
                : 'border-transparent text-(--text-muted) hover:text-(--text-main)'
            }`}
          >
            <Inbox className="w-4 h-4" />
            <span>{locale === 'ar' ? 'طلبات الانضمام والتسجيل' : 'Join Applications'}</span>
          </button>
        </div>

        {activeTab === 'applications' && (
          <div className="rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-6 shadow-sm">
            <PlayerJoinRequestsTab />
          </div>
        )}

        {activeTab === 'roster' && (
          <>
            {/* Filter and Search Bar */}
            <div className="rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-4 shadow-sm">
              <form
                onSubmit={handleSearchSubmit}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
              >
                {/* Search Input */}
                <div className="relative">
                  <Search className="absolute inset-s-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-(--text-muted) pointer-events-none" />
                  <input
                    type="text"
                    id="input-search-players"
                    aria-label={locale === 'ar' ? 'بحث عن لاعب' : 'Search players'}
                    value={filters.searchTerm}
                    onChange={(e) => setFilter('searchTerm', e.target.value)}
                    placeholder={
                      canViewSensitive
                        ? locale === 'ar'
                          ? 'بحث بالاسم أو الرقم القومي...'
                          : 'Search name or national ID...'
                        : locale === 'ar'
                          ? 'بحث بالاسم أو رقم الهاتف...'
                          : 'Search name or phone...'
                    }
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) ps-10 pe-9 py-2.5 text-xs text-(--text-main) placeholder-(--text-muted) focus:border-(--accent-primary) focus:bg-[var(--bg-surface)] transition-all outline-none"
                  />
                  {filters.searchTerm && (
                    <button
                      type="button"
                      onClick={() => setFilter('searchTerm', '')}
                      aria-label={locale === 'ar' ? 'مسح البحث' : 'Clear search'}
                      className="absolute end-3 top-1/2 -translate-y-1/2 text-(--text-muted) hover:text-(--text-main)"
                    >
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Branch Filter */}
                <div>
                  <select
                    id="select-filter-branch"
                    aria-label={locale === 'ar' ? 'تصفية حسب الفرع' : 'Filter by branch'}
                    value={filters.branchId}
                    onChange={(e) => setFilter('branchId', e.target.value)}
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:bg-[var(--bg-surface)] transition-all outline-none"
                  >
                    <option value="">{locale === 'ar' ? 'كل الفروع' : 'All Branches'}</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Status Filter */}
                <div>
                  <select
                    id="select-filter-status"
                    aria-label={locale === 'ar' ? 'تصفية حسب الحالة' : 'Filter by status'}
                    value={filters.status}
                    onChange={(e) => setFilter('status', e.target.value as PlayerStatus | '')}
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:bg-[var(--bg-surface)] transition-all outline-none"
                  >
                    <option value="">{locale === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
                    <option value="ACTIVE">{locale === 'ar' ? 'نشط (Active)' : 'Active'}</option>
                    <option value="INACTIVE">
                      {locale === 'ar' ? 'غير نشط (Inactive)' : 'Inactive'}
                    </option>
                    <option value="SUSPENDED">
                      {locale === 'ar' ? 'موقوف (Suspended)' : 'Suspended'}
                    </option>
                  </select>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    id="btn-apply-filters"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-(--accent-primary) px-3.5 py-2.5 text-xs font-bold text-(--accent-primary-fg) hover:brightness-110 transition-all cursor-pointer shadow-sm"
                  >
                    <Filter className="h-3.5 w-3.5" />
                    <span>{t('common.filter')}</span>
                  </button>

                  <button
                    type="button"
                    id="btn-refresh-players"
                    onClick={list.resetAndReload}
                    className="inline-flex items-center justify-center rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-2.5 text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
                    title={t('common.refresh')}
                  >
                    <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </form>
            </div>

            {/* Load error (previously only logged to the console) */}
            {list.error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-500 flex items-center gap-3"
              >
                <span className="flex-1 font-medium">{list.error}</span>
                <button
                  type="button"
                  onClick={list.retry}
                  className="rounded-lg border border-red-500/40 px-3 py-1.5 font-semibold hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  {locale === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                </button>
              </div>
            )}

            {/* Players Table Container */}
            <div className="rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] overflow-hidden shadow-sm">
              {isFetching && players.length === 0 ? (
                <TableSkeleton rows={8} cols={5} />
              ) : players.length === 0 ? (
                <div className="py-16 text-center px-4 space-y-2">
                  <Users className="h-12 w-12 mx-auto text-(--text-muted) opacity-50 mb-2" />
                  <h3 className="text-base font-bold text-(--text-main)">
                    {t('common.noResults')}
                  </h3>
                  <p className="text-xs text-(--text-muted) max-w-sm mx-auto mb-4">
                    {locale === 'ar'
                      ? 'تأكد من صحة كلمات البحث أو قم بإلغاء الفلاتر المحددة لعرض كافة اللاعبين.'
                      : 'Check your search query or clear filters to view all players.'}
                  </p>
                  {canCreatePlayers && (
                    <Link
                      href="/players/new"
                      className="inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-(--accent-primary-fg) shadow hover:brightness-110 transition-all"
                    >
                      <UserPlus className="h-4 w-4" />
                      <span>{locale === 'ar' ? 'تسجيل لاعب جديد' : 'Enroll Player'}</span>
                    </Link>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead className="bg-(--bg-surface-subtle) border-b border-(--border-subtle) text-(--text-muted)">
                      <tr>
                        <th className="py-3.5 px-4 font-bold text-start">{t('common.player')}</th>
                        <th className="py-3.5 px-4 font-bold text-start">
                          {locale === 'ar' ? 'الميلاد / الجنس' : 'DOB / Gender'}
                        </th>
                        <th className="py-3.5 px-4 font-bold text-start">{t('common.branch')}</th>
                        <th className="py-3.5 px-4 font-bold text-start">{t('common.guardian')}</th>
                        <th className="py-3.5 px-4 font-bold text-start">{t('common.status')}</th>
                        <th className="py-3.5 px-4 font-bold text-end">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {players.map((p) => {
                        const currentBranch = p.currentBranch;
                        const primaryGuardian = p.primaryGuardian;

                        return (
                          <tr
                            key={p.id}
                            className="hover:bg-(--bg-surface-subtle)/50 transition-colors"
                          >
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--badge-bg) text-[var(--accent-primary)] font-bold text-xs border border-(--badge-border) shadow-inner">
                                  {p.firstName.charAt(0)}
                                </div>
                                <div className="min-w-0">
                                  <Link
                                    href={`/players/${p.id}`}
                                    className="font-bold text-(--text-main) hover:text-(--accent-primary) transition-colors truncate block"
                                  >
                                    {p.firstName} {p.lastName}
                                  </Link>
                                  {canViewSensitive && p.nationalId && (
                                    <div className="text-[10px] text-(--text-muted) font-mono mt-0.5">
                                      {locale === 'ar' ? 'هوية:' : 'ID:'} {p.nationalId}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4">
                              <span className="text-(--text-main) block font-medium">
                                {p.dateOfBirth ? p.dateOfBirth.slice(0, 10) : '-'}
                              </span>
                              <span className="text-[11px] text-(--text-muted)">
                                {p.gender === 'MALE'
                                  ? locale === 'ar'
                                    ? 'ذكر'
                                    : 'Male'
                                  : locale === 'ar'
                                    ? 'أنثى'
                                    : 'Female'}
                              </span>
                            </td>

                            <td className="py-3.5 px-4">
                              {currentBranch ? (
                                <span className="inline-flex items-center rounded-lg bg-(--bg-surface-subtle) px-2.5 py-1 text-xs text-(--text-main) font-semibold border border-(--border-subtle)">
                                  {currentBranch.name}
                                </span>
                              ) : (
                                <span className="text-(--text-muted) text-[11px]">
                                  {locale === 'ar' ? 'غير مقيد' : 'Unassigned'}
                                </span>
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              {primaryGuardian ? (
                                <div>
                                  <div className="font-medium text-(--text-main)">
                                    {primaryGuardian.firstName} {primaryGuardian.lastName}
                                  </div>
                                  <div className="text-[10px] text-(--text-muted) font-mono flex items-center gap-1 mt-0.5">
                                    <Phone className="h-3 w-3 text-[var(--accent-primary)]" />
                                    {primaryGuardian.phone}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-(--text-muted)">-</span>
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              <StatusBadge
                                status={p.status}
                                label={t(`common.${p.status.toLowerCase()}`, p.status)}
                              />
                            </td>

                            <td className="py-3.5 px-4 text-end">
                              <Link
                                href={`/players/${p.id}`}
                                id={`link-player-profile-${p.id}`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-1.5 text-xs font-semibold text-(--text-main) hover:border-[var(--accent-primary)] hover:text-(--accent-primary) transition-all shadow-sm"
                              >
                                <User className="h-3.5 w-3.5" />
                                <span>{locale === 'ar' ? 'عرض الملف' : 'View Profile'}</span>
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-(--border-subtle) px-4 py-3 text-xs text-(--text-muted)">
                  <div>
                    {locale === 'ar' ? (
                      <>
                        صفحة <span className="font-bold text-(--text-main)">{page}</span> من{' '}
                        <span className="font-bold text-(--text-main)">{totalPages}</span>
                      </>
                    ) : (
                      <>
                        Page <span className="font-bold text-(--text-main)">{page}</span> of{' '}
                        <span className="font-bold text-(--text-main)">{totalPages}</span>
                      </>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      id="btn-prev-page"
                      disabled={page <= 1}
                      onClick={() => list.goToPage(page - 1)}
                      className="inline-flex items-center gap-1 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-1.5 font-semibold text-(--text-main) disabled:opacity-40 disabled:cursor-not-allowed hover:border-[var(--accent-primary)] transition-colors"
                    >
                      <PrevIcon className="h-4 w-4" />
                      <span>{t('common.back')}</span>
                    </button>
                    <button
                      type="button"
                      id="btn-next-page"
                      disabled={page >= totalPages}
                      onClick={() => list.goToPage(page + 1)}
                      className="inline-flex items-center gap-1 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-1.5 font-semibold text-(--text-main) disabled:opacity-40 disabled:cursor-not-allowed hover:border-[var(--accent-primary)] transition-colors"
                    >
                      <span>{t('common.next')}</span>
                      <NextIcon className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

export default function PlayersPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-(--bg-base) flex items-center justify-center text-(--text-muted)">
          <RefreshCw className="h-8 w-8 animate-spin text-[var(--accent-primary)]" />
        </div>
      }
    >
      <PlayersPageContent />
    </React.Suspense>
  );
}
