import { describe, expect, it } from 'vitest';
import { offerText, timeLeftText } from './offer-text';

const offer = (freeMonths: number | null, percent: number | null, forMonths: number | null) => ({
  freeMonths,
  discountPercent: percent,
  discountMonths: forMonths,
});

describe('offerText', () => {
  it('says what a new academy gets', () => {
    expect(offerText(offer(1, null, null), true)).toBe('أول شهر مجانًا');
    expect(offerText(offer(2, null, null), true)).toBe('أول شهرين مجانًا');
    expect(offerText(offer(null, 20, 3), true)).toBe('خصم 20% لمدة 3 شهور');
    expect(offerText(offer(1, 20, 12), true)).toBe('أول شهر مجانًا، وبعده خصم 20% لمدة 12 شهر');
    expect(offerText(offer(1, 20, 1), false)).toBe('First month free, then 20% off for a month');
    expect(offerText(offer(3, null, null), false)).toBe('First 3 months free');
  });
});

describe('timeLeftText', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  const left = (endsAt: string | null) => timeLeftText(endsAt, true, now);

  it('counts down the last month only', () => {
    expect(left('2027-01-02T00:00:00Z')).toBe('آخر يوم');
    expect(left('2027-01-03T00:00:00Z')).toBe('باقي يومين');
    expect(left('2027-01-08T12:00:00Z')).toBe('باقي 7 أيام');
    expect(left('2027-01-15T12:00:00Z')).toBe('باقي 14 يوم');
    expect(left('2027-06-01T00:00:00Z')).toBeNull();
    expect(left('2026-12-01T00:00:00Z')).toBeNull();
    expect(left(null)).toBeNull();
  });
});
