import { describe, expect, it } from 'vitest';
import { CreatePlatformAnnouncementRequestSchema } from '@academy/shared';
import {
  EMPTY_FORM,
  fromAnnouncement,
  toRequest,
  type AnnouncementForm,
} from './announcement-form';

const form = (over: Partial<AnnouncementForm> = {}): AnnouncementForm => ({
  ...EMPTY_FORM(new Date('2027-01-01T10:00:00')),
  title: 'عرض الافتتاح',
  message: 'سجّل وخد أول شهر مجانًا',
  endsAt: '2027-01-15T10:00',
  hasOffer: true,
  freeMonths: '١',
  ...over,
});

describe('announcement form', () => {
  it('sends what the API accepts, and reads it back the same', () => {
    const { request } = toRequest(form({ buttonLabel: 'سجّل', buttonUrl: '/register' }));
    expect(CreatePlatformAnnouncementRequestSchema.safeParse(request).success).toBe(true);
    expect(request?.offer).toEqual({ freeMonths: 1, discountPercent: null, discountMonths: null });
    const saved = { ...request!, id: 'x', createdAt: '', isActive: true } as never;
    expect(toRequest(fromAnnouncement(saved)).request).toEqual(request);
  });

  it.each([
    [{ title: ' ' }, 'Write a title'],
    [{ endsAt: '' }, 'An offer needs an end'],
    [{ endsAt: '2026-12-31T10:00' }, 'It must end after it starts'],
    [{ freeMonths: '' }, 'Write free months or a discount'],
    [{ freeMonths: '1.5' }, 'Free months: 1 to 12'],
    [{ discountPercent: '20' }, 'Write the discount and for how many months'],
    [{ buttonLabel: 'Go' }, 'The button needs a text and a link'],
    [
      { buttonLabel: 'Go', buttonUrl: '//x.test' },
      'The link starts with / (a page of this site) or https://',
    ],
    [{ hasOffer: false, showInApp: false, showOnLanding: false }, 'Choose where it shows'],
  ] as Array<[Partial<AnnouncementForm>, string]>)('explains %o', (over, message) => {
    expect(toRequest(form(over)).problem?.en).toBe(message);
  });
});
