'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Pencil, Users } from 'lucide-react';
import type { PlayerSubscriptionState, SubscriptionSettings } from '@academy/shared';
import { apiClient } from '@/api/client';
import { getErrorMessage } from '@/lib/http/api-error';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { useLocale } from '@/contexts/locale-context';
import { SubscriptionFeeFields } from '@/features/attendance/components/SubscriptionFeeFields';
import {
  defaultFee,
  EXEMPT,
  EXEMPT_HINT,
  exemptLabel,
  matchesSearch,
  parseAmount,
  readFee,
  type FeeChoice,
} from '@/features/attendance/quick-roster';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';

type Filter = 'ALL' | 'OWING' | 'SPECIAL' | 'EXEMPT' | 'NONE';

export function filterPlayers(
  players: PlayerSubscriptionState[],
  filter: Filter,
  search: string,
): PlayerSubscriptionState[] {
  return players.filter(
    (p) =>
      matchesSearch(p.playerName, search) &&
      (filter === 'ALL' || (filter === 'OWING' ? p.outstanding > 0 : p.kind === filter)),
  );
}

const CARD =
  'rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-5 shadow-xs space-y-3';
const INPUT =
  'min-w-0 rounded-lg border border-(--border-subtle) bg-(--bg-surface) px-3 py-2 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)';

/**
 * The academy's subscriptions (owner decisions 2026-12-30), for the owner and the admins: one fee for every player,
 * changed at any time, and a different one for a player who needs it. Quick attendance shows the same at once.
 */
export function SubscriptionSettingsPanel({ onChanged }: { onChanged?: () => void }) {
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { label: currencyLabel } = useAcademyCurrency();
  const { toast } = useToast();
  const confirm = useConfirm();

  const [settings, setSettings] = useState<SubscriptionSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feeText, setFeeText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const amountOf = (n: number) => `${n.toLocaleString()} ${currencyLabel}`;

  const load = useCallback(async () => {
    setError(null);
    try {
      setSettings(await apiClient.finance.getSubscriptionSettings());
    } catch (err) {
      setError(
        getErrorMessage(err, isAr ? 'تعذر تحميل الاشتراكات' : 'Could not load the subscriptions'),
      );
    }
  }, [isAr]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(
    () => filterPlayers(settings?.players ?? [], filter, search),
    [settings, filter, search],
  );

  if (error) {
    return (
      <div role="alert" className={CARD}>
        <p className="text-sm text-rose-600">{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          {isAr ? 'حاول تاني' : 'Try again'}
        </Button>
      </div>
    );
  }
  if (!settings) {
    return (
      <p role="status" className="py-10 text-center text-sm text-(--text-muted)">
        {isAr ? 'بيحمّل الاشتراكات...' : 'Loading the subscriptions...'}
      </p>
    );
  }

  const { unifiedFee, players } = settings;
  const count = (f: Filter) => filterPlayers(players, f, '').length;
  const fee = parseAmount(feeText);

  const saveUnified = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fee === null || isSaving) return;
    const isFirst = unifiedFee === null;
    const effect = isFirst
      ? isAr
        ? `${count('NONE')} لاعب ملهمش اشتراك هيمشوا عليه، ومحسوب من أول حصة حضرها كل واحد، يعني الشهور اللي فاتت هتظهر عليه. اللي عنده اشتراك بقيمة تانية هيفضل زي ما هو.`
        : `${count('NONE')} players without a subscription get it, counted from the first session each attended, so past months show as owed. Players on another amount keep it.`
      : settings.canCorrectUnpaid
        ? isAr
          ? 'الاشتراك الموحّد متحدد النهارده، فالتغيير هيصلّح كمان الشهور غير المدفوعة اللي اتحسبت بيه.'
          : 'It was first set today, so the unpaid months it was given to are corrected too.'
        : isAr
          ? 'القيمة الجديدة هتمشي على كل لاعب من ميعاد شهره الجاي. الشهر الحالي والشهور القديمة هيفضلوا بقيمتهم.'
          : "It starts with each player's next month. The current and past months keep their fee.";
    const agreed = await confirm({
      title: isAr
        ? `الاشتراك الموحّد ${amountOf(fee)} في الشهر؟`
        : `Unified subscription ${amountOf(fee)} a month?`,
      message: effect,
      confirmText: isAr ? 'فعّل' : 'Apply',
      cancelText: isAr ? 'رجوع' : 'Back',
    });
    if (!agreed) return;
    setIsSaving(true);
    try {
      setSettings(await apiClient.finance.setUnifiedSubscription({ feeAmount: fee }));
      setFeeText('');
      toast.success(isAr ? 'الاشتراك الموحّد اتحفظ' : 'The unified subscription is saved');
      onChanged?.();
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر حفظ الاشتراك' : 'Could not save the subscription'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const savePlayer = async (
    playerId: string,
    choice: NonNullable<ReturnType<typeof readFee>>,
  ): Promise<void> => {
    try {
      const res = await apiClient.finance.setPlayerSubscription(playerId, choice);
      setSettings({
        ...settings,
        players: players.map((p) => (p.playerId === playerId ? res.player : p)),
      });
      setEditing(null);
      toast.success(
        isAr
          ? `الاشتراك اتحفظ، ومحسوب من ${res.startDate}`
          : `Subscription saved, counted from ${res.startDate}`,
      );
      onChanged?.();
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر حفظ الاشتراك' : 'Could not save the subscription'),
      );
    }
  };

  const FILTERS: Array<{ value: Filter; label: string }> = [
    { value: 'ALL', label: isAr ? 'الكل' : 'All' },
    { value: 'OWING', label: isAr ? 'عليهم فلوس' : 'Owing' },
    { value: 'SPECIAL', label: isAr ? 'اشتراك خاص' : 'Special' },
    { value: 'EXEMPT', label: isAr ? 'معفيين' : 'Exempt' },
    { value: 'NONE', label: isAr ? 'من غير اشتراك' : 'No subscription' },
  ];

  return (
    <div className="space-y-6">
      <section aria-labelledby="unified-subscription-title" className={CARD}>
        <h3 id="unified-subscription-title" className="text-sm font-bold text-(--text-main)">
          {isAr ? 'الاشتراك الموحّد لكل اللاعيبة' : 'Unified subscription for every player'}
        </h3>
        <p className="text-sm text-(--text-muted)">
          {unifiedFee === null
            ? isAr
              ? 'لسه متحددش. اكتب قيمة الشهر وهتتفعل لكل اللاعيبة.'
              : 'Not set yet. Enter the monthly amount to apply it to every player.'
            : isAr
              ? `القيمة الحالية ${amountOf(unifiedFee)} في الشهر`
              : `Currently ${amountOf(unifiedFee)} a month`}
        </p>
        <form onSubmit={(e) => void saveUnified(e)} className="flex flex-wrap items-center gap-2">
          <input
            id="unified-subscription-fee"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={feeText}
            disabled={isSaving}
            onChange={(e) => setFeeText(e.target.value)}
            aria-label={isAr ? 'قيمة الاشتراك الموحّد' : 'Unified subscription fee'}
            aria-invalid={feeText.trim() !== '' && fee === null}
            placeholder={
              unifiedFee === null
                ? isAr
                  ? `القيمة (${currencyLabel})`
                  : `Amount (${currencyLabel})`
                : isAr
                  ? 'القيمة الجديدة'
                  : 'New amount'
            }
            className={`${INPUT} w-44`}
          />
          <Button
            type="submit"
            size="sm"
            variant="primary"
            disabled={fee === null || fee === unifiedFee || isSaving}
          >
            {isSaving
              ? isAr
                ? 'بيتحفظ...'
                : 'Saving...'
              : unifiedFee === null
                ? isAr
                  ? 'فعّل لكل اللاعيبة'
                  : 'Apply to every player'
                : isAr
                  ? 'غيّر القيمة'
                  : 'Change it'}
          </Button>
        </form>
      </section>

      <section aria-labelledby="player-subscriptions-title" className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id="player-subscriptions-title"
            className="flex items-center gap-2 text-sm font-bold text-(--text-main)"
          >
            <Users className="h-4 w-4 text-(--accent-primary)" aria-hidden />
            {isAr ? 'اشتراك كل لاعب' : "Each player's subscription"}
          </h3>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={isAr ? 'دوّر على لاعب' : 'Search players'}
            placeholder={isAr ? 'دوّر على لاعب' : 'Search players'}
            className={`${INPUT} w-full sm:w-56`}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                filter === f.value
                  ? 'border-(--accent-primary) text-(--accent-primary)'
                  : 'border-(--border-subtle) text-(--text-muted)'
              }`}
            >
              {f.label} ({count(f.value)})
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-xs text-(--text-muted)">
            {isAr ? 'مفيش لاعيبة هنا.' : 'No players here.'}
          </p>
        ) : (
          <ul className="divide-y divide-(--border-subtle)">
            {shown.map((p) => (
              <PlayerRow
                key={p.playerId}
                player={p}
                settings={settings}
                isAr={isAr}
                currencyLabel={currencyLabel}
                isEditing={editing === p.playerId}
                onEdit={(open) => setEditing(open ? p.playerId : null)}
                onSave={(choice) => savePlayer(p.playerId, choice)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function PlayerRow({
  player,
  settings,
  isAr,
  currencyLabel,
  isEditing,
  onEdit,
  onSave,
}: {
  player: PlayerSubscriptionState;
  settings: SubscriptionSettings;
  isAr: boolean;
  currencyLabel: string;
  isEditing: boolean;
  onEdit: (open: boolean) => void;
  onSave: (choice: NonNullable<ReturnType<typeof readFee>>) => Promise<void>;
}) {
  const amountOf = (n: number) => `${n.toLocaleString()} ${currencyLabel}`;
  const { unifiedFee } = settings;
  const nextFee = player.next && player.next.feeAmount !== player.feeAmount ? player.next : null;
  return (
    <li className="space-y-2 py-3 text-xs" data-testid={`subscription-${player.playerId}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-bold text-(--text-main)">{player.playerName}</p>
          <p className="text-(--text-muted)">
            {player.kind === 'NONE'
              ? unifiedFee === null
                ? isAr
                  ? 'لسه ملوش اشتراك'
                  : 'No subscription yet'
                : isAr
                  ? `${amountOf(unifiedFee)}، بيبدأ من أول حصة يحضرها`
                  : `${amountOf(unifiedFee)}, from the first session he attends`
              : player.exemptFrom
                ? exemptLabel(player.exemptFrom, isAr)
                : amountOf(player.feeAmount ?? 0)}
            {nextFee &&
              (isAr
                ? ` · ${amountOf(nextFee.feeAmount)} من ${nextFee.date}`
                : ` · ${amountOf(nextFee.feeAmount)} from ${nextFee.date}`)}
          </p>
        </div>
        {player.kind === 'SPECIAL' && (
          <span className="rounded-md bg-violet-500/10 px-2 py-0.5 font-semibold text-violet-600">
            {isAr ? 'اشتراك خاص' : 'Special'}
          </span>
        )}
        {player.outstanding > 0 ? (
          <span className="inline-flex items-center gap-1 font-bold text-amber-600">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden />
            {isAr ? `عليه ${amountOf(player.outstanding)}` : `Owes ${amountOf(player.outstanding)}`}
            {player.unpaidCount > 1 &&
              (isAr ? ` (${player.unpaidCount} شهور)` : ` (${player.unpaidCount} periods)`)}
          </span>
        ) : (
          player.kind !== 'NONE' &&
          player.kind !== 'EXEMPT' && (
            <span className="font-semibold text-emerald-600">{isAr ? 'مسدد' : 'Paid'}</span>
          )
        )}
        <button
          type="button"
          aria-expanded={isEditing}
          onClick={() => onEdit(!isEditing)}
          className="inline-flex items-center gap-1 rounded-lg border border-(--border-subtle) px-2.5 py-1.5 font-semibold text-(--accent-primary) hover:border-(--accent-primary)"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          {isAr ? 'تعديل الاشتراك' : 'Edit subscription'}
        </button>
      </div>
      {isEditing && (
        <EditForm
          settings={settings}
          isAr={isAr}
          currencyLabel={currencyLabel}
          idPrefix={`subscription-${player.playerId}`}
          startsUnified={player.kind === 'SPECIAL' || player.kind === 'EXEMPT'}
          onSave={onSave}
        />
      )}
    </li>
  );
}

function EditForm({
  settings,
  isAr,
  currencyLabel,
  idPrefix,
  startsUnified,
  onSave,
}: {
  settings: SubscriptionSettings;
  isAr: boolean;
  currencyLabel: string;
  idPrefix: string;
  /** An exempt player, or one on his own subscription, is most often brought back to the unified one. */
  startsUnified: boolean;
  onSave: (choice: NonNullable<ReturnType<typeof readFee>>) => Promise<void>;
}) {
  const [choice, setChoice] = useState<FeeChoice>(
    defaultFee(startsUnified ? settings.unifiedFee : null),
  );
  const [isSaving, setIsSaving] = useState(false);
  const ready = readFee(choice);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || isSaving) return;
        setIsSaving(true);
        void onSave(ready).finally(() => setIsSaving(false));
      }}
      className="space-y-1.5 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SubscriptionFeeFields
          idPrefix={idPrefix}
          plans={settings.plans}
          unifiedFee={settings.unifiedFee}
          value={choice}
          onChange={setChoice}
          isAr={isAr}
          currencyLabel={currencyLabel}
          disabled={isSaving}
        />
        <Button type="submit" size="sm" variant="primary" disabled={!ready || isSaving}>
          {isSaving ? (isAr ? 'بيتحفظ...' : 'Saving...') : isAr ? 'احفظ' : 'Save'}
        </Button>
      </div>
      <p className="text-[11px] text-(--text-muted)">
        {choice.planId === EXEMPT
          ? isAr
            ? EXEMPT_HINT.ar
            : EXEMPT_HINT.en
          : isAr
            ? 'لو دافع شهره الحالي، التعديل يبدأ من الشهر الجاي.'
            : 'When his current month is paid, the change starts with the next one.'}
      </p>
    </form>
  );
}
