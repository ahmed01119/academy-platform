import type { CreatePlatformAnnouncementRequest, PlatformAnnouncementItem } from '@academy/shared';

/** What is typed; numbers stay text until they are sent. */
export interface AnnouncementForm {
  title: string;
  message: string;
  type: PlatformAnnouncementItem['type'];
  targetRole: PlatformAnnouncementItem['targetRole'];
  showOnLanding: boolean;
  showInApp: boolean;
  startsAt: string;
  endsAt: string;
  buttonLabel: string;
  buttonUrl: string;
  hasOffer: boolean;
  freeMonths: string;
  discountPercent: string;
  discountMonths: string;
}

/** A moment as <input type="datetime-local"> writes it: the reader's own clock. */
export function localDateTime(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export const EMPTY_FORM = (now = new Date()): AnnouncementForm => ({
  title: '',
  message: '',
  type: 'INFO',
  targetRole: 'ALL',
  showOnLanding: true,
  showInApp: true,
  startsAt: localDateTime(now),
  endsAt: '',
  buttonLabel: '',
  buttonUrl: '',
  hasOffer: false,
  freeMonths: '',
  discountPercent: '',
  discountMonths: '',
});

export function fromAnnouncement(a: PlatformAnnouncementItem): AnnouncementForm {
  const text = (n: number | null | undefined) => (n ? String(n) : '');
  return {
    title: a.title,
    message: a.message,
    type: a.type,
    targetRole: a.targetRole,
    showOnLanding: a.showOnLanding,
    showInApp: a.showInApp,
    startsAt: localDateTime(new Date(a.startsAt)),
    endsAt: a.endsAt ? localDateTime(new Date(a.endsAt)) : '',
    buttonLabel: a.buttonLabel ?? '',
    buttonUrl: a.buttonUrl ?? '',
    hasOffer: a.offer !== null,
    freeMonths: text(a.offer?.freeMonths),
    discountPercent: text(a.offer?.discountPercent),
    discountMonths: text(a.offer?.discountMonths),
  };
}

type Problem = { ar: string; en: string };

/** Null: empty. Undefined: not a whole number between 1 and `max`. */
function wholeNumber(text: string, max: number): number | null | undefined {
  const plain = text.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  if (plain === '') return null;
  const n = Number(plain);
  return /^\d+$/.test(plain) && n >= 1 && n <= max ? n : undefined;
}

/** The request, or what is wrong in words. The API and the database check the same rules again. */
export function toRequest(
  form: AnnouncementForm,
):
  | { request: CreatePlatformAnnouncementRequest; problem: null }
  | { request: null; problem: Problem } {
  const fail = (ar: string, en: string) => ({ request: null, problem: { ar, en } });
  if (form.title.trim().length < 3) return fail('اكتب عنوان الإعلان', 'Write a title');
  if (form.message.trim().length < 5) return fail('اكتب نص الإعلان', 'Write the text');
  if (!form.showOnLanding && !form.showInApp && !form.hasOffer)
    return fail('اختار يظهر فين', 'Choose where it shows');
  const startsAt = form.startsAt ? new Date(form.startsAt) : new Date();
  const endsAt = form.endsAt ? new Date(form.endsAt) : null;
  if (endsAt && endsAt <= startsAt)
    return fail('النهاية لازم تبقى بعد البداية', 'It must end after it starts');
  const buttonLabel = form.buttonLabel.trim();
  const buttonUrl = form.buttonUrl.trim();
  if (Boolean(buttonLabel) !== Boolean(buttonUrl))
    return fail('الزرار محتاج كلمة ولينك', 'The button needs a text and a link');
  if (buttonUrl && !/^(\/([^/\\]|$)|https:\/\/)/.test(buttonUrl))
    return fail(
      'اللينك يبدأ بـ / (صفحة في الموقع) أو https://',
      'The link starts with / (a page of this site) or https://',
    );

  let offer: CreatePlatformAnnouncementRequest['offer'] = null;
  if (form.hasOffer) {
    const freeMonths = wholeNumber(form.freeMonths, 12);
    const discountPercent = wholeNumber(form.discountPercent, 100);
    const discountMonths = wholeNumber(form.discountMonths, 24);
    if (freeMonths === undefined) return fail('الشهور المجانية من 1 لـ 12', 'Free months: 1 to 12');
    if (discountPercent === undefined) return fail('الخصم من 1 لـ 100', 'Discount: 1 to 100');
    if (discountMonths === undefined)
      return fail('شهور الخصم من 1 لـ 24', 'Discount months: 1 to 24');
    if ((discountPercent === null) !== (discountMonths === null))
      return fail('اكتب نسبة الخصم ولكام شهر', 'Write the discount and for how many months');
    if (freeMonths === null && discountPercent === null)
      return fail('اكتب شهور مجانية أو خصم', 'Write free months or a discount');
    if (!endsAt) return fail('العرض لازم يبقى له نهاية', 'An offer needs an end');
    offer = { freeMonths, discountPercent, discountMonths };
  }
  return {
    problem: null,
    request: {
      title: form.title.trim(),
      message: form.message.trim(),
      type: form.type,
      targetRole: form.targetRole,
      showOnLanding: form.showOnLanding,
      showInApp: form.showInApp,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt?.toISOString() ?? null,
      buttonLabel: buttonLabel || null,
      buttonUrl: buttonUrl || null,
      offer,
    },
  };
}
