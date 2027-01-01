import React from 'react';
import { CreditCard, Loader2 } from 'lucide-react';
import {
  FAMILY_PAYMENTS_SHOWN,
  type FamilyAccount,
  type FamilyAccountState,
  type PaymentDueItem,
} from '@academy/shared';
import { CURRENCY_ARABIC_SYMBOLS } from '@/contexts/locale-context';
import { translateBillingCycle, translatePaymentMethod } from '@/utils/data-translator';

const STATES: Record<FamilyAccountState, { ar: string; en: string; style: string }> = {
  PAID: {
    ar: 'مسدد',
    en: 'Paid up',
    style: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  },
  OWES: {
    ar: 'عليه مستحقات',
    en: 'Payment due',
    style: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
  },
  EXEMPT: {
    ar: 'معفي من الاشتراك',
    en: 'Exempt',
    style: 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30',
  },
  STOPPED: {
    ar: 'الاشتراك متوقف',
    en: 'Subscription stopped',
    style: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  },
  NONE: {
    ar: 'لسه مفيش اشتراك',
    en: 'No subscription yet',
    style: 'bg-(--bg-surface-subtle) text-(--text-muted) border-(--border-subtle)',
  },
};

/** Subscriptions and the expenses on the player's account together. */
export function totalDue(account: FamilyAccount): number {
  return (account.charges ?? []).reduce((sum, c) => sum + c.outstanding, account.outstanding);
}

export function formatAmount(amount: number, currency: string, ar: boolean): string {
  const number = amount.toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-US', {
    maximumFractionDigits: 2,
  });
  return `${number} ${ar ? (CURRENCY_ARABIC_SYMBOLS[currency] ?? currency) : currency}`;
}

/** A calendar day (YYYY-MM-DD) is shown as written; a moment is shown on the reader's clock. */
function formatDate(value: string, ar: boolean): string {
  return new Date(value).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(value.length === 10 ? { timeZone: 'UTC' } : {}),
  });
}

interface FamilyAccountCardProps {
  account: FamilyAccount;
  locale: 'ar' | 'en';
  /** The subscription whose checkout is being opened. */
  payingId: string | null;
  onPay: (subscriptionId: string) => void;
}

/** One player's subscription, what he owes and what he paid. */
export function FamilyAccountCard({ account, locale, payingId, onPay }: FamilyAccountCardProps) {
  const ar = locale === 'ar';
  const { subscription, next, exemptFrom, dues, payments, currency } = account;
  const state = STATES[account.state];
  const charges = account.charges ?? [];
  const amount = (value: number) => formatAmount(value, currency, ar);
  const planLabel = subscription?.isUnified
    ? ar
      ? 'الاشتراك الموحّد'
      : 'Unified subscription'
    : (subscription?.planName ?? (ar ? 'اشتراك خاص' : 'Special subscription'));

  return (
    <article className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-5 shadow-sm space-y-4">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-(--text-main)">{account.playerName}</h3>
          <p className="text-xs text-(--text-muted)">{account.academyName}</p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-bold ${state.style}`}>
          {ar ? state.ar : state.en}
        </span>
      </header>

      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <Fact label={ar ? 'المطلوب دلوقتي' : 'Due now'} value={amount(totalDue(account))} strong />
        {subscription && account.state !== 'EXEMPT' && (
          <Fact
            label={`${planLabel} (${translateBillingCycle(subscription.billingPeriod, locale)})`}
            value={amount(subscription.netAmount)}
            note={
              subscription.discountAmount > 0
                ? ar
                  ? `بعد خصم ${amount(subscription.discountAmount)} من ${amount(subscription.feeAmount)}`
                  : `After a discount of ${amount(subscription.discountAmount)} from ${amount(subscription.feeAmount)}`
                : undefined
            }
          />
        )}
        {next && (
          <Fact
            label={ar ? 'التجديد الجاي' : 'Next renewal'}
            value={formatDate(next.date, ar)}
            note={ar ? `بقيمة ${amount(next.amount)}` : `For ${amount(next.amount)}`}
          />
        )}
        {exemptFrom && (
          <Fact
            label={ar ? 'معفي من الاشتراك من' : 'Exempt from'}
            value={formatDate(exemptFrom, ar)}
          />
        )}
      </dl>

      {dues.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-bold text-(--text-main)">
            {ar ? 'المستحقات' : 'Amounts due'}
          </h4>
          <ul className="divide-y divide-(--border-subtle)">
            {dues.map((due) => (
              <DueRow
                key={due.subscriptionId}
                due={due}
                ar={ar}
                payingId={payingId}
                onPay={onPay}
              />
            ))}
          </ul>
        </div>
      )}

      {charges.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-bold text-(--text-main)">
            {ar ? 'مصروفات على حساب اللاعب' : "Expenses on the player's account"}
          </h4>
          <ul className="divide-y divide-(--border-subtle)">
            {charges.map((charge) => (
              <li
                key={charge.id}
                className="py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-(--text-main) break-words">
                    {charge.description}
                  </div>
                  <div className="text-(--text-muted)">
                    {formatDate(charge.date, ar)}
                    {charge.repaid > 0 &&
                      ` · ${ar ? 'اتدفع' : 'paid'} ${amount(charge.repaid)} ${ar ? 'من' : 'of'} ${amount(charge.amount)}`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-(--text-main)">
                    {amount(charge.outstanding)}
                  </span>
                  <span className="text-(--text-muted)">
                    {ar ? 'السداد لدى الأكاديمية' : 'Pay at the academy'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="border-t border-(--border-subtle) pt-3">
        <summary className="cursor-pointer text-xs font-bold text-(--text-main)">
          {ar ? 'سجل الدفعات' : 'Payment history'} (
          {payments.length.toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-US')})
        </summary>
        {payments.length === 0 ? (
          <p className="pt-3 text-xs text-(--text-muted)">
            {ar ? 'لسه مفيش دفعات متسجلة.' : 'No payments recorded yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-(--border-subtle) pt-1">
            {payments.map((payment) => (
              <li
                key={payment.id}
                className="py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0 text-(--text-muted)">
                  <div className="font-semibold text-(--text-main)">
                    {formatDate(payment.paidAt, ar)}
                  </div>
                  <div>
                    {translatePaymentMethod(payment.method, locale)}
                    {payment.receiptNumber && (
                      <>
                        {' · '}
                        {ar ? 'إيصال ' : 'Receipt '}
                        <bdi>{payment.receiptNumber}</bdi>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-end">
                  <span
                    className={`text-sm font-bold ${
                      payment.isReversed ? 'line-through text-(--text-muted)' : 'text-(--text-main)'
                    }`}
                  >
                    {amount(payment.amount)}
                  </span>
                  {payment.isReversed && (
                    <div className="text-rose-700 dark:text-rose-400">
                      {ar ? 'اتلغت من الأكاديمية' : 'Cancelled by the academy'}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {payments.length === FAMILY_PAYMENTS_SHOWN && (
          <p className="pt-2 text-xs text-(--text-muted)">
            {ar ? 'دي أحدث الدفعات بس.' : 'Only the latest payments are shown.'}
          </p>
        )}
      </details>
    </article>
  );
}

function Fact({
  label,
  value,
  note,
  strong,
}: {
  label: string;
  value: string;
  note?: string;
  strong?: boolean;
}) {
  return (
    <div className="rounded-lg bg-(--bg-surface-subtle) p-3 space-y-0.5">
      <dt className="text-(--text-muted)">{label}</dt>
      <dd className={`font-bold text-(--text-main) ${strong ? 'text-lg' : 'text-sm'}`}>{value}</dd>
      {note && <dd className="text-(--text-muted)">{note}</dd>}
    </div>
  );
}

function DueRow({
  due,
  ar,
  payingId,
  onPay,
}: {
  due: PaymentDueItem;
  ar: boolean;
  payingId: string | null;
  onPay: (subscriptionId: string) => void;
}) {
  return (
    <li className="py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs">
      <span className="text-(--text-muted)">
        {ar ? 'مستحق من ' : 'Due since '}
        {formatDate(due.dueDate, ar)}
      </span>
      <div className="flex items-center gap-3">
        <span className="text-sm font-bold text-(--text-main)">
          {formatAmount(due.outstandingBalance, due.currency, ar)}
        </span>
        {due.canPayOnline ? (
          <button
            type="button"
            onClick={() => onPay(due.subscriptionId)}
            disabled={payingId !== null}
            className="inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-(--accent-primary-fg) shadow hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer"
          >
            {payingId === due.subscriptionId ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="h-4 w-4" />
            )}
            <span>{ar ? 'ادفع الآن' : 'Pay now'}</span>
          </button>
        ) : (
          <span className="text-(--text-muted)">
            {ar ? 'السداد لدى الأكاديمية' : 'Pay at the academy'}
          </span>
        )}
      </div>
    </li>
  );
}
