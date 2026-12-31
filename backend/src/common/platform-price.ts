import { money } from './money';

type Amount = Parameters<typeof money>[0];

interface PricedSubscription {
  negotiatedPrice: Amount | null;
  plan: { priceMonthly: Amount };
  discountPercent?: number | null;
  discountEndsAt?: Date | null;
}

/** The discount of the offer an academy registered with, while it still runs. */
export function runningDiscount(
  sub: Pick<PricedSubscription, 'discountPercent' | 'discountEndsAt'>,
  now = new Date(),
): { percent: number; endsAt: Date } | null {
  if (!sub.discountPercent || !sub.discountEndsAt || sub.discountEndsAt <= now) return null;
  return { percent: sub.discountPercent, endsAt: sub.discountEndsAt };
}

/** What an academy pays the platform for one month now. */
export function currentMonthlyPrice(sub: PricedSubscription, now = new Date()): number {
  const price = money(sub.negotiatedPrice ?? sub.plan.priceMonthly);
  return money(price * (1 - (runningDiscount(sub, now)?.percent ?? 0) / 100));
}
