import type { RegistrationOffer } from '@academy/shared';

const DAY_MS = 86_400_000;

/** "شهر", "شهرين", "3 شهور", "11 شهر". */
function months(n: number, isAr: boolean): string {
  if (!isAr) return n === 1 ? 'month' : `${n} months`;
  if (n === 1) return 'شهر';
  if (n === 2) return 'شهرين';
  return `${n} ${n <= 10 ? 'شهور' : 'شهر'}`;
}

/** The offer in a few words, for a badge. */
export function offerText(offer: RegistrationOffer, isAr: boolean): string {
  const parts: string[] = [];
  if (offer.freeMonths) {
    parts.push(isAr ? `أول ${months(offer.freeMonths, true)} مجانًا` : freeText(offer.freeMonths));
  }
  if (offer.discountPercent && offer.discountMonths) {
    parts.push(
      isAr
        ? `خصم ${offer.discountPercent}% لمدة ${months(offer.discountMonths, true)}`
        : `${offer.discountPercent}% off for ${offer.discountMonths === 1 ? 'a month' : months(offer.discountMonths, false)}`,
    );
  }
  return parts.join(isAr ? '، وبعده ' : ', then ');
}

const freeText = (n: number) => (n === 1 ? 'First month free' : `First ${n} months free`);

/** How long is left, or null when it does not end or ends later than a month from now. */
export function timeLeftText(
  endsAt: string | null,
  isAr: boolean,
  now = Date.now(),
): string | null {
  if (!endsAt) return null;
  const left = new Date(endsAt).getTime() - now;
  if (left <= 0 || left > 31 * DAY_MS) return null;
  const days = Math.ceil(left / DAY_MS);
  if (days === 1) return isAr ? 'آخر يوم' : 'Last day';
  if (!isAr) return `${days} days left`;
  if (days === 2) return 'باقي يومين';
  return `باقي ${days} ${days <= 10 ? 'أيام' : 'يوم'}`;
}
