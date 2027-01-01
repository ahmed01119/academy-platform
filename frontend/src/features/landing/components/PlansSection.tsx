'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Building2, Gift, Tag, UserCog, Users } from 'lucide-react';
import type { PublicPlan, PublicPlatformInfo } from '@academy/shared';
import { offerText } from '@/features/announcements/offer-text';
import { CURRENCY_ARABIC_SYMBOLS } from '@/contexts/locale-context';

/** The subscription plans on sale (owner decision 2026-12-31), as the platform admin edits them. */
export function PlansSection({ info, isAr }: { info: PublicPlatformInfo; isAr: boolean }) {
  const [isYearly, setIsYearly] = useState(false);
  if (info.plans.length === 0) return null;
  const hasYearly = info.plans.some((p) => p.priceYearly > 0);

  return (
    <section
      id="plans"
      aria-labelledby="plans-title"
      className="py-16 sm:py-24 bg-(--bg-surface-subtle) border-b border-(--border-subtle)"
    >
      <div className="mx-auto max-w-7xl space-y-8 px-4 sm:px-6 lg:px-8">
        <header className="space-y-3 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-(--badge-border) bg-(--badge-bg) px-3 py-1 text-xs font-bold text-(--accent-primary)">
            <Tag className="h-3.5 w-3.5" />
            {isAr ? 'باقات الاشتراك' : 'Plans'}
          </span>
          <h2 id="plans-title" className="text-2xl font-extrabold text-(--text-main) sm:text-3xl">
            {isAr ? 'اختار الباقة على قد أكاديميتك' : 'A plan for the size of your academy'}
          </h2>
          {info.offer && (
            <p className="mx-auto flex w-fit items-center gap-2 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white">
              <Gift className="h-4 w-4" />
              {offerText(info.offer, isAr)}
              {isAr ? ' لو سجلت قبل ' : ' if you register before '}
              {new Date(info.offer.endsAt).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
                day: 'numeric',
                month: 'long',
              })}
            </p>
          )}
          {hasYearly && (
            <div
              role="group"
              aria-label={isAr ? 'مدة الاشتراك' : 'Billing period'}
              className="mx-auto flex w-fit rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-1"
            >
              {[false, true].map((yearly) => (
                <button
                  key={String(yearly)}
                  type="button"
                  aria-pressed={isYearly === yearly}
                  onClick={() => setIsYearly(yearly)}
                  className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-bold ${
                    isYearly === yearly
                      ? 'bg-(--accent-primary) text-(--accent-primary-fg)'
                      : 'text-(--text-muted)'
                  }`}
                >
                  {yearly ? (isAr ? 'سنوي' : 'Yearly') : isAr ? 'شهري' : 'Monthly'}
                </button>
              ))}
            </div>
          )}
        </header>
        <ul className="flex flex-wrap justify-center gap-5">
          {info.plans.map((plan) => (
            <PlanCard key={plan.code} plan={plan} isYearly={isYearly} isAr={isAr} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function PlanCard({
  plan,
  isYearly,
  isAr,
}: {
  plan: PublicPlan;
  isYearly: boolean;
  isAr: boolean;
}) {
  const showsYearly = isYearly && plan.priceYearly > 0;
  const price = showsYearly ? plan.priceYearly : plan.priceMonthly;
  const saved = showsYearly ? plan.priceMonthly * 12 - plan.priceYearly : 0;
  const currency = isAr ? (CURRENCY_ARABIC_SYMBOLS[plan.currency] ?? plan.currency) : plan.currency;
  const isByAgreement = plan.priceMonthly === 0;
  const limits = [
    { icon: Users, label: isAr ? 'لاعب' : 'players', value: plan.maxPlayers },
    { icon: UserCog, label: isAr ? 'مدرب' : 'coaches', value: plan.maxCoaches },
    { icon: Building2, label: isAr ? 'فرع' : 'branches', value: plan.maxBranches },
  ];

  return (
    <li
      data-plan={plan.code}
      className="flex w-full flex-col gap-5 rounded-2xl border border-(--border-app) bg-(--bg-surface) p-6 shadow-sm sm:w-72 xl:w-[17.5rem]"
    >
      <div className="space-y-1">
        <h3 className="text-lg font-extrabold text-(--text-main)">{plan.name}</h3>
        {plan.description && (
          <p className="text-xs leading-relaxed text-(--text-muted)">{plan.description}</p>
        )}
      </div>
      <div>
        {isByAgreement ? (
          <p className="text-2xl font-black text-(--accent-primary)">
            {isAr ? 'حسب الاتفاق' : 'By agreement'}
          </p>
        ) : (
          <p className="text-3xl font-black text-(--accent-primary)">
            {price.toLocaleString('en-US')}{' '}
            <span className="text-xs font-semibold text-(--text-muted)">
              {currency}{' '}
              {showsYearly ? (isAr ? 'في السنة' : 'a year') : isAr ? 'في الشهر' : 'a month'}
            </span>
          </p>
        )}
        {saved > 0 && (
          <p className="text-xs font-bold text-emerald-600">
            {isAr
              ? `بتوفر ${saved.toLocaleString('en-US')} ${currency}`
              : `You save ${saved.toLocaleString('en-US')} ${currency}`}
          </p>
        )}
      </div>
      {/* The limits of a plan priced by agreement are part of the agreement. */}
      {!isByAgreement && (
        <ul className="space-y-2 border-t border-(--border-subtle) pt-4 text-xs text-(--text-main)">
          {limits.map(({ icon: Icon, label, value }) => (
            <li key={label} className="flex items-center gap-2">
              <Icon aria-hidden className="h-4 w-4 text-(--accent-primary)" />
              {isAr ? 'لحد ' : 'Up to '}
              <b>{value.toLocaleString('en-US')}</b> {label}
            </li>
          ))}
        </ul>
      )}
      <Link
        href={`/register?plan=${encodeURIComponent(plan.code)}`}
        className="mt-auto rounded-xl bg-(--accent-primary) px-4 py-3 text-center text-sm font-bold text-(--accent-primary-fg) hover:brightness-110"
      >
        {isAr ? 'سجّل أكاديميتك' : 'Register your academy'}
      </Link>
    </li>
  );
}
