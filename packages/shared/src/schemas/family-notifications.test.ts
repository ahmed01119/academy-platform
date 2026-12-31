import { describe, expect, it } from 'vitest';
import {
  attendanceNotification,
  isPushEndpoint,
  renewalNotification,
  SavePushSubscriptionSchema,
} from './family-notifications';
import { localizeNotification } from './notification-text';

const seen = {
  playerName: 'ليلى محمود',
  groupName: 'U12 (A)',
  date: '2026-12-31',
  startTime: '17:00',
};

describe('family notifications', () => {
  it.each([
    ['PRESENT', 'اتسجل حضور', 'حضور'],
    ['LATE', 'اتسجل تأخير', 'تأخير'],
    ['ABSENT', 'اتسجل غياب', 'غياب'],
    ['EXCUSED', 'غياب بعذر', 'غياب بعذر'],
  ] as const)('shows %s in Arabic', (status, title, word) => {
    expect(localizeNotification(attendanceNotification({ ...seen, status }), 'ar')).toEqual({
      title,
      body: `ليلى محمود: ${word} في حصة U12 (A)، يوم 2026-12-31 الساعة 17:00.`,
    });
  });

  it('shows a correction and a renewal in Arabic, and the stored English to an English reader', () => {
    const correction = attendanceNotification({ ...seen, status: 'PRESENT', corrected: true });
    expect(localizeNotification(correction, 'ar')).toEqual({
      title: 'تصحيح في الحضور',
      body: 'حضور ليلى محمود في حصة U12 (A) يوم 2026-12-31 الساعة 17:00 اتعدّل إلى: حضور.',
    });
    expect(localizeNotification(correction, 'en')).toBe(correction);
    const renewal = { playerName: 'Omar Ali', date: '2027-01-05', amount: 1650, currency: 'EGP' };
    expect(localizeNotification(renewalNotification(renewal), 'ar')).toEqual({
      title: 'الاشتراك قرب يتجدد',
      body: 'اشتراك Omar Ali هيتجدد يوم 2027-01-05 بقيمة 1,650 ج.م.',
    });
  });

  it('accepts the addresses of the browsers push services only', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/a:b',
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://wns2-db5p.notify.windows.com/w/?token=x',
      'https://web.push.apple.com/x',
    ]) {
      expect(isPushEndpoint(url), url).toBe(true);
    }
    for (const url of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user@fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evilpush.apple.com/x',
      'https://169.254.169.254/latest',
      'not a url',
    ]) {
      expect(isPushEndpoint(url), url).toBe(false);
    }
    const good = {
      endpoint: 'https://web.push.apple.com/x',
      p256dh: 'B'.repeat(87),
      auth: 'a'.repeat(22),
    };
    expect(SavePushSubscriptionSchema.parse(good).locale).toBe('ar');
    expect(SavePushSubscriptionSchema.safeParse({ ...good, p256dh: 'short' }).success).toBe(false);
  });
});
