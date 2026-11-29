'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, ChevronDown, Globe2, Search } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { apiClient } from '@/api/client';

interface AcademyOption {
  tenantId: string;
  name: string;
  hint: string;
}

interface AcademySwitcherProps {
  locale: string;
  roleLabels: Record<string, string>;
}

/**
 * Chooses the academy the app works in. Members pick among their academies; the platform owner and platform admins
 * can open any academy (owner decision 2026-11-28) and go back to the platform console.
 */
export function AcademySwitcher({ locale, roleLabels }: AcademySwitcherProps) {
  const router = useRouter();
  const { user, activeTenant, memberships, switchTenant, leaveAcademy } = useAuth();
  const isAr = locale === 'ar';
  const isPlatformStaff = Boolean(user?.isPlatformSuperAdmin || user?.isPlatformOwner);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [allAcademies, setAllAcademies] = useState<AcademyOption[] | null>(null);

  useEffect(() => {
    if (!isOpen || !isPlatformStaff || allAcademies) return;
    apiClient.platform
      .listAcademies()
      .then((items) =>
        setAllAcademies(
          items.map((a) => ({
            tenantId: a.id,
            name: a.name,
            hint:
              a.status === 'ACTIVE' ? (isAr ? 'نشطة' : 'Active') : isAr ? 'موقوفة' : 'Suspended',
          })),
        ),
      )
      .catch(() => setAllAcademies([]));
  }, [isOpen, isPlatformStaff, allAcademies, isAr]);

  const options = useMemo<AcademyOption[]>(() => {
    const mine = memberships.map((m) => ({
      tenantId: m.tenantId,
      name: m.tenantName,
      hint: roleLabels[m.role] || m.role,
    }));
    const others = (allAcademies ?? []).filter((a) => !mine.some((m) => m.tenantId === a.tenantId));
    const query = search.trim().toLowerCase();
    return [...mine, ...others].filter((a) => !query || a.name.toLowerCase().includes(query));
  }, [memberships, allAcademies, roleLabels, search]);

  if (!activeTenant && !isPlatformStaff) return null;
  if (!isPlatformStaff && memberships.length === 0) return null;

  const currentLabel = activeTenant?.platformView
    ? isAr
      ? 'إدارة المنصة'
      : 'Platform'
    : activeTenant?.role
      ? roleLabels[activeTenant.role] || activeTenant.role
      : '';

  const choose = async (tenantId: string) => {
    setIsOpen(false);
    await switchTenant(tenantId);
    router.push('/dashboard');
  };

  const backToPlatform = async () => {
    setIsOpen(false);
    await leaveAcademy();
    router.push('/platform?tab=academies');
  };

  return (
    <div className="px-3 py-3 border-b border-(--border-subtle) relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-2.5 text-xs text-(--text-main) hover:border-emerald-500/50 transition-all text-start"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-(--badge-bg) text-(--accent-primary) font-bold">
            {activeTenant ? <Building2 className="h-4 w-4" /> : <Globe2 className="h-4 w-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-bold truncate text-[11px] text-(--text-main)">
              {activeTenant?.tenantName ?? (isAr ? 'كل الأكاديميات' : 'All academies')}
            </div>
            <div className="text-[10px] text-(--text-muted) truncate">
              {activeTenant
                ? currentLabel
                : isAr
                  ? 'اختار أكاديمية لإدارتها'
                  : 'Pick one to manage'}
            </div>
          </div>
        </div>
        <ChevronDown className="h-3.5 w-3.5 text-(--text-muted) shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute inset-s-3 inset-e-3 top-full mt-1 rounded-xl border border-(--border-app) bg-(--bg-surface) p-1.5 shadow-2xl z-50">
          {isPlatformStaff && (
            <>
              {activeTenant && (
                <button
                  type="button"
                  onClick={() => void backToPlatform()}
                  className="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-(--accent-primary) hover:bg-(--bg-surface-subtle)"
                >
                  <Globe2 className="h-3.5 w-3.5" />
                  {isAr ? 'رجوع لإدارة المنصة' : 'Back to the platform'}
                </button>
              )}
              <label className="mt-1 flex items-center gap-1.5 rounded-lg border border-(--border-subtle) px-2 py-1">
                <Search className="h-3.5 w-3.5 text-(--text-muted)" />
                <input
                  name="academy-search"
                  type="search"
                  aria-label={isAr ? 'دوّر على أكاديمية' : 'Find an academy'}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isAr ? 'دوّر على أكاديمية...' : 'Find an academy...'}
                  className="w-full bg-transparent text-xs outline-none"
                />
              </label>
            </>
          )}
          <div className="mt-1 space-y-0.5 max-h-64 overflow-y-auto">
            {isPlatformStaff && allAcademies === null ? (
              <div className="px-2 py-2 text-[11px] text-(--text-muted)">
                {isAr ? 'جارٍ التحميل...' : 'Loading...'}
              </div>
            ) : options.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-(--text-muted)">
                {isAr ? 'مفيش أكاديميات' : 'No academies'}
              </div>
            ) : (
              options.map((a) => (
                <button
                  key={a.tenantId}
                  type="button"
                  onClick={() => void choose(a.tenantId)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs text-start transition-colors ${
                    a.tenantId === activeTenant?.tenantId
                      ? 'bg-emerald-500/15 text-(--accent-primary) font-bold'
                      : 'text-(--text-main) hover:bg-(--bg-surface-subtle)'
                  }`}
                >
                  <span className="truncate text-[11px]">{a.name}</span>
                  <span className="text-[9px] text-(--text-muted) shrink-0">{a.hint}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
