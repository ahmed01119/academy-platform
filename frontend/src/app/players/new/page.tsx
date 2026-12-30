'use client';

import React, { useEffect, useState } from 'react';
import { useAcademySports } from '@/hooks/useAcademySports';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { Permission } from '@academy/shared';
import type { AccessRule } from '@/lib/auth/access-rules';
import { useLocale } from '@/contexts/locale-context';
import { AppShell } from '../../../components/layout/AppShell';
import { PageHeader } from '../../../components/ui/PageHeader';
import { api, apiClient, getErrorMessage } from '@/api/client';
import { PageSkeleton } from '@/components/ui/skeleton';
import {
  buildCreatePlayerPayload,
  validateNewPlayerForm,
  type NewPlayerFormValues,
} from '@/features/players/new-player-form';
import type { BranchSummary, SportCode } from '@academy/shared';
import { UserPlus, AlertCircle, Save, GitBranch, Building2 } from 'lucide-react';
import { PlayerProfileFields } from '@/features/players/components/PlayerProfileFields';
import {
  EMPTY_LOGIN_ACCOUNT,
  PlayerLoginAccounts,
  type LoginAccountDraft,
} from '@/features/players/components/PlayerLoginAccounts';
import { isInitialPasswordValid } from '@/components/ui/InitialPasswordField';
import { accountCreationErrorMessage } from '@/features/auth/account-creation';
import {
  EMPTY_PLAYER_PROFILE,
  type PlayerProfileFieldValues,
} from '@/features/players/player-profile-fields';
import { localDateString } from '@/lib/dates';

const PAGE_ACCESS: AccessRule = { anyOf: [Permission.PLAYERS_CREATE] };

/** Client checks of the optional sign-in accounts (the API re-validates them). */
function validateLoginAccounts(
  player: LoginAccountDraft,
  guardian: LoginAccountDraft,
  lang: 'ar' | 'en',
): string | null {
  const ar = lang === 'ar';
  for (const draft of [player, guardian]) {
    if (!draft.enabled) continue;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.email.trim())) {
      return ar
        ? 'اكتب بريد إلكتروني صحيح لحساب الدخول.'
        : 'Enter a valid e-mail for the sign-in account.';
    }
    if (!isInitialPasswordValid(draft.password)) {
      return ar
        ? 'كلمة المرور لازم تكون 8 حروف على الأقل وفيها حرف كبير وصغير ورقم ورمز.'
        : 'The password needs 8+ characters with upper and lower case, a number and a symbol.';
    }
  }
  if (
    player.enabled &&
    guardian.enabled &&
    player.email.trim().toLowerCase() === guardian.email.trim().toLowerCase()
  ) {
    return ar
      ? 'اللاعب وولي الأمر محتاجين إيميلين مختلفين.'
      : 'The player and the guardian need different e-mail addresses.';
  }
  return null;
}

export default function NewPlayerPage() {
  const router = useRouter();
  const { user, activeTenant, isLoading, switchTenant } = useAuth();
  const { locale } = useLocale();
  const { mainSport: openAcademySport } = useAcademySports();

  // Owner decision 2026-11-29: platform staff choose the academy first, then one of its branches; academy staff
  // choose among their own academy's branches only (the API scopes the list and re-checks the branch).
  const isPlatformStaff = Boolean(user?.isPlatformSuperAdmin || user?.isPlatformOwner);
  const [academies, setAcademies] = useState<Array<{ id: string; name: string }>>([]);
  const [academyId, setAcademyId] = useState('');
  const [chosenAcademySport, setChosenAcademySport] = useState<SportCode | null>(null);
  /** The academy the player joins: the chosen one (platform staff) or the open one. */
  const targetAcademyId = isPlatformStaff ? academyId : (activeTenant?.tenantId ?? '');
  const mainSport = isPlatformStaff ? (chosenAcademySport ?? openAcademySport) : openAcademySport;

  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form State: the shared player fields, then the branch enrollment.
  const [profile, setProfile] = useState<PlayerProfileFieldValues>(EMPTY_PLAYER_PROFILE);

  // Branch
  const [branchId, setBranchId] = useState('');
  // Today on this device (an ISO date in UTC was yesterday after midnight in Egypt).
  const [startDate, setStartDate] = useState(() => localDateString());

  // Optional sign-in accounts (owner decision 2026-11-28).
  const [playerLogin, setPlayerLogin] = useState<LoginAccountDraft>(EMPTY_LOGIN_ACCOUNT);
  const [guardianLogin, setGuardianLogin] = useState<LoginAccountDraft>(EMPTY_LOGIN_ACCOUNT);

  useAccessGuard(PAGE_ACCESS);

  // Platform staff: every active academy, the open one preselected.
  useEffect(() => {
    if (!isPlatformStaff) return;
    setAcademyId((prev) => prev || activeTenant?.tenantId || '');
    void apiClient.platform
      .listAcademies({ status: 'ACTIVE' })
      .then((list) => setAcademies(list.map((a) => ({ id: a.id, name: a.name }))))
      .catch(() => setAcademies([]));
  }, [isPlatformStaff, activeTenant?.tenantId]);

  // The branches (and, for platform staff, the main sport) of the academy the player joins.
  useEffect(() => {
    setBranches([]);
    setBranchId('');
    if (!user || !targetAcademyId) return;
    const forAcademy = isPlatformStaff ? targetAcademyId : undefined;
    let cancelled = false;
    void api.branches
      .list({ status: 'ACTIVE' }, forAcademy)
      .then((data) => {
        if (cancelled) return;
        setBranches(data);
        // One branch: it is the player's branch unless someone picks another.
        if (data.length === 1 && data[0]?.id) setBranchId(data[0].id);
      })
      .catch(() => undefined);
    if (forAcademy) {
      void api.tenancy
        .getProfile(forAcademy)
        .then((profile) => {
          if (!cancelled) setChosenAcademySport((profile.sports?.[0] as SportCode) ?? null);
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [user, targetAcademyId, isPlatformStaff]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const values: NewPlayerFormValues = {
      ...profile,
      branchId,
      enrollmentStartDate: startDate,
    };
    const lang = locale === 'ar' ? 'ar' : 'en';
    if (isPlatformStaff && !academyId) {
      setErrorMessage(lang === 'ar' ? 'اختاري الأكاديمية الأول' : 'Choose the academy first');
      return;
    }
    const validationError = validateNewPlayerForm(values, lang);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }
    const loginError = validateLoginAccounts(playerLogin, guardianLogin, lang);
    if (loginError) {
      setErrorMessage(loginError);
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildCreatePlayerPayload(values, lang, mainSport);
      const account = (draft: LoginAccountDraft) =>
        draft.enabled ? { email: draft.email.trim(), password: draft.password } : undefined;
      const created = await api.players.create(
        {
          ...payload,
          primaryGuardian: {
            ...payload.primaryGuardian,
            email: guardianLogin.enabled
              ? guardianLogin.email.trim()
              : payload.primaryGuardian.email,
          },
          playerAccount: account(playerLogin),
          guardianAccount: account(guardianLogin),
        },
        isPlatformStaff ? academyId : undefined,
      );
      // The player's page belongs to their academy: platform staff continue inside it.
      if (isPlatformStaff && academyId !== activeTenant?.tenantId) await switchTenant(academyId);
      router.push(`/players/${created.id}`);
    } catch (err: unknown) {
      const fallback = getErrorMessage(
        err,
        locale === 'ar' ? 'فشل في تسجيل اللاعب' : 'Failed to enroll player',
      );
      setErrorMessage(accountCreationErrorMessage(err, locale, fallback));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <AppShell>
        <PageSkeleton variant="detail" />
      </AppShell>
    );
  }

  return (
    <AppShell
      breadcrumbs={[
        { label: locale === 'ar' ? 'اللاعبين' : 'Athletes', href: '/players' },
        { label: locale === 'ar' ? 'تسجيل لاعب جديد' : 'Enroll New Player' },
      ]}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <PageHeader
          title={locale === 'ar' ? 'استمارة تسجيل لاعب جديد' : 'New Athlete Enrollment Form'}
          description={
            locale === 'ar'
              ? 'تسجيل بيانات اللاعب الرياضية وتعيين ولي الأمر وقيده بالفرع المستهدف فوراً.'
              : 'Register athlete athletic profile, assign primary guardian, and enroll in target branch.'
          }
          icon={UserPlus}
        />

        {errorMessage && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-500 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
            <div className="flex-1 font-medium">{errorMessage}</div>
          </div>
        )}

        {/* Form Container */}
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Platform staff choose the academy first (owner decision 2026-11-29); its branches follow below. */}
          {isPlatformStaff && (
            <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-(--border-subtle) pb-3 text-sm font-bold text-(--text-main)">
                <Building2 className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>{locale === 'ar' ? 'الأكاديمية' : 'Academy'}</span>
              </div>
              <div>
                <label
                  htmlFor="select-academy"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {locale === 'ar' ? 'الأكاديمية *' : 'Academy *'}
                </label>
                <select
                  id="select-academy"
                  name="academyId"
                  value={academyId}
                  onChange={(e) => setAcademyId(e.target.value)}
                  className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                >
                  <option value="">
                    {locale === 'ar' ? 'اختاري الأكاديمية...' : 'Select academy...'}
                  </option>
                  {academies.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <PlayerProfileFields
            values={profile}
            onChange={(patch) => setProfile((current) => ({ ...current, ...patch }))}
            locale={locale === 'ar' ? 'ar' : 'en'}
            idPrefix="new-player"
            disabled={isSubmitting}
          />

          {/* Section 3: Initial Branch Enrollment */}
          <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 border-b border-(--border-subtle) pb-3 text-sm font-bold text-(--text-main)">
              <GitBranch className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>{locale === 'ar' ? '3. القيد بفرع الأكاديمية' : '3. Branch Enrollment'}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="select-initial-branch"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {locale === 'ar' ? 'الفرع المخصص *' : 'Assigned Branch *'}
                </label>
                <select
                  required
                  id="select-initial-branch"
                  name="branchId"
                  disabled={!targetAcademyId}
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                >
                  <option value="">
                    {!targetAcademyId
                      ? locale === 'ar'
                        ? 'اختاري الأكاديمية الأول'
                        : 'Choose the academy first'
                      : locale === 'ar'
                        ? 'اختر الفرع...'
                        : 'Select branch...'}
                  </option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} {b.city ? `(${b.city})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="input-enrollment-start"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {locale === 'ar' ? 'تاريخ بدء القيد' : 'Enrollment Start Date'}
                </label>
                <input
                  type="date"
                  id="input-enrollment-start"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                />
              </div>
            </div>
          </div>

          <PlayerLoginAccounts
            player={playerLogin}
            guardian={guardianLogin}
            onPlayerChange={setPlayerLogin}
            onGuardianChange={setGuardianLogin}
            locale={locale === 'ar' ? 'ar' : 'en'}
            disabled={isSubmitting}
          />

          {/* Actions Bar */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-(--border-subtle)">
            <Link
              href="/players"
              className="rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-5 py-2.5 text-xs font-semibold text-(--text-muted) hover:text-(--text-main) transition-colors"
            >
              {locale === 'ar' ? 'إلغاء' : 'Cancel'}
            </Link>

            <button
              type="submit"
              id="btn-submit-player"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-6 py-2.5 text-xs font-semibold shadow-sm hover:brightness-110 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>
                {isSubmitting
                  ? locale === 'ar'
                    ? 'جارٍ الحفظ...'
                    : 'Saving...'
                  : locale === 'ar'
                    ? 'تسجيل وقيد اللاعب'
                    : 'Enroll Athlete'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
