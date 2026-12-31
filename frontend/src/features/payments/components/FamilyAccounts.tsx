'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import type { FamilyAccount } from '@academy/shared';
import { api, getErrorMessage } from '@/api/client';
import { ErrorState } from '@/components/ui/ErrorState';
import { useLocale } from '@/contexts/locale-context';
import { FamilyAccountCard, formatAmount, totalDue } from './FamilyAccountCard';

/** What the signed-in player, or a guardian's children, pay the academy: subscription, dues and payments made. */
export function FamilyAccounts() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const [accounts, setAccounts] = useState<FamilyAccount[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setAccounts(await api.payments.listFamilyAccounts());
    } catch {
      // Said on the page: an empty section would read as "nothing is due".
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pay = async (subscriptionId: string) => {
    setPayError(null);
    setPayingId(subscriptionId);
    try {
      const { checkoutUrl } = await api.payments.startOnlinePayment(subscriptionId);
      window.location.assign(checkoutUrl);
    } catch (err) {
      setPayError(
        getErrorMessage(
          err,
          ar ? 'تعذر بدء الدفع، حاول مرة أخرى.' : 'Could not start the payment, please try again.',
        ),
      );
      setPayingId(null);
    }
  };

  if (accounts?.length === 0) return null;

  const owing = accounts?.filter((a) => totalDue(a) > 0) ?? [];
  const sameCurrency = new Set(owing.map((a) => a.currency)).size === 1;
  const canPayOnline = owing.some((a) => a.dues.some((d) => d.canPayOnline));

  return (
    <section aria-labelledby="family-accounts-title" className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2
          id="family-accounts-title"
          className="text-base font-bold text-(--text-main) flex items-center gap-2"
        >
          <CreditCard className="h-5 w-5 text-(--accent-primary)" />
          <span>{ar ? 'الاشتراك والمدفوعات' : 'Subscription and payments'}</span>
        </h2>
        {canPayOnline && (
          <span className="text-xs text-(--text-muted) flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            {ar ? 'دفع آمن عبر Paymob' : 'Secure payment by Paymob'}
          </span>
        )}
      </div>

      {loadFailed && (
        <ErrorState
          message={
            ar
              ? 'مقدرناش نحمّل بيانات الاشتراك والمدفوعات. حاول تاني.'
              : 'We could not load the subscription and payments. Please try again.'
          }
          onRetry={() => void load()}
        />
      )}

      {!accounts && !loadFailed && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-5 text-xs text-(--text-muted)"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{ar ? 'بنحمّل بيانات الاشتراك...' : 'Loading the subscription...'}</span>
        </div>
      )}

      {payError && (
        <p
          role="alert"
          className="rounded-lg bg-rose-500/10 border border-rose-500/20 p-3 text-xs text-rose-700 dark:text-rose-300"
        >
          {payError}
        </p>
      )}

      {owing.length > 1 && sameCurrency && (
        <p className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-4 text-sm font-bold text-(--text-main)">
          {ar ? 'إجمالي المطلوب لكل الأبناء: ' : 'Total due for all children: '}
          {formatAmount(
            owing.reduce((sum, a) => sum + totalDue(a), 0),
            owing[0]!.currency,
            ar,
          )}
        </p>
      )}

      {accounts?.map((account) => (
        <FamilyAccountCard
          key={account.playerId}
          account={account}
          locale={locale}
          payingId={payingId}
          onPay={(id) => void pay(id)}
        />
      ))}
    </section>
  );
}
