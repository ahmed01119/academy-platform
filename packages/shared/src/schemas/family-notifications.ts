import { z } from 'zod';
import { ACCOUNT_BODIES_AR, ACCOUNT_TITLES_AR } from './expenses';

/*
 * What a guardian is told about his child (owner decision 2026-12-31). Notifications are stored in one language
 * (English) with the values they carry; the web page and the phone notification both show them in the reader's language
 * through this file, so the wording exists once.
 */

export type FamilyAttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';

export interface FamilyNotificationText {
  title: string;
  body: string;
}

const STATUS_TITLES: Record<FamilyAttendanceStatus, string> = {
  PRESENT: 'Attended training',
  LATE: 'Late for training',
  ABSENT: 'Absent from training',
  EXCUSED: 'Excused from training',
};
const CORRECTED_TITLE = 'Attendance corrected';
const RENEWAL_TITLE = 'Subscription renews soon';

/** Arabic titles by the stored title. */
export const FAMILY_TITLES_AR: Record<string, string> = {
  [STATUS_TITLES.PRESENT]: 'اتسجل حضور',
  [STATUS_TITLES.LATE]: 'اتسجل تأخير',
  [STATUS_TITLES.ABSENT]: 'اتسجل غياب',
  [STATUS_TITLES.EXCUSED]: 'غياب بعذر',
  [CORRECTED_TITLE]: 'تصحيح في الحضور',
  [RENEWAL_TITLE]: 'الاشتراك قرب يتجدد',
};

const STATUS_AR: Record<string, string> = {
  present: 'حضور',
  late: 'تأخير',
  absent: 'غياب',
  excused: 'غياب بعذر',
};
const CURRENCY_AR: Record<string, string> = { EGP: 'ج.م', SAR: 'ر.س', AED: 'د.إ' };

/** [pattern of the stored text, Arabic text from the values it carries] */
export const FAMILY_BODIES_AR: Array<[RegExp, (m: string[]) => string]> = [
  [
    /^(.+) was marked (present|late|absent|excused) at (.+) on (\S+), (\S+)\.$/s,
    (m) => `${m[1]}: ${STATUS_AR[m[2]!]} في حصة ${m[3]}، يوم ${m[4]} الساعة ${m[5]}.`,
  ],
  [
    /^The attendance of (.+) at (.+) on (\S+), (\S+) was corrected to (present|late|absent|excused)\.$/s,
    (m) =>
      `حضور ${m[1]} في حصة ${m[2]} يوم ${m[3]} الساعة ${m[4]} اتعدّل إلى: ${STATUS_AR[m[5]!]}.`,
  ],
  [
    /^The subscription of (.+) renews on (\S+): (\S+) ([A-Z]{3})\.$/s,
    (m) => `اشتراك ${m[1]} هيتجدد يوم ${m[2]} بقيمة ${m[3]} ${CURRENCY_AR[m[4]!] ?? m[4]}.`,
  ],
];

export function attendanceNotification(v: {
  playerName: string;
  groupName: string;
  date: string;
  startTime: string;
  status: FamilyAttendanceStatus;
  /** The family was told another status before. */
  corrected?: boolean;
}): FamilyNotificationText {
  const status = v.status.toLowerCase();
  return v.corrected
    ? {
        title: CORRECTED_TITLE,
        body: `The attendance of ${v.playerName} at ${v.groupName} on ${v.date}, ${v.startTime} was corrected to ${status}.`,
      }
    : {
        title: STATUS_TITLES[v.status],
        body: `${v.playerName} was marked ${status} at ${v.groupName} on ${v.date}, ${v.startTime}.`,
      };
}

export function renewalNotification(v: {
  playerName: string;
  date: string;
  amount: number;
  currency: string;
}): FamilyNotificationText {
  return {
    title: RENEWAL_TITLE,
    body: `The subscription of ${v.playerName} renews on ${v.date}: ${v.amount.toLocaleString('en-US')} ${v.currency}.`,
  };
}

/** The stored text in the reader's language. */
export function familyNotificationIn(
  locale: string,
  stored: FamilyNotificationText,
): FamilyNotificationText {
  if (locale !== 'ar') return stored;
  for (const [pattern, toArabic] of [...FAMILY_BODIES_AR, ...ACCOUNT_BODIES_AR]) {
    const m = pattern.exec(stored.body);
    if (m) {
      const title = FAMILY_TITLES_AR[stored.title] ?? ACCOUNT_TITLES_AR[stored.title];
      return { title: title ?? stored.title, body: toArabic(m) };
    }
  }
  return stored;
}

/** The push services of the browsers. The server sends to these addresses only, never to one a client makes up. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^(.+\.)?push\.services\.mozilla\.com$/,
  /^(.+\.)?notify\.windows\.com$/,
  /^(.+\.)?push\.apple\.com$/,
];

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.port === '' &&
      url.username === '' &&
      url.password === '' &&
      PUSH_HOSTS.some((h) => h.test(url.hostname))
    );
  } catch {
    return false;
  }
}

const PushEndpointSchema = z
  .string()
  .max(2000)
  .refine(isPushEndpoint, 'Not the address of a known push service');

export const SavePushSubscriptionSchema = z.object({
  endpoint: PushEndpointSchema,
  // An uncompressed P-256 point (65 bytes) and a 16-byte secret, in base64url.
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/),
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/),
  locale: z.enum(['ar', 'en']).default('ar'),
});
export type SavePushSubscription = z.infer<typeof SavePushSubscriptionSchema>;

export const RemovePushSubscriptionSchema = z.object({ endpoint: PushEndpointSchema });

/** Null when phone notifications are not configured on this server. */
export interface PushConfigResponse {
  publicKey: string | null;
}
