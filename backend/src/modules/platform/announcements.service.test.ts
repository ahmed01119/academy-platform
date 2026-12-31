import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CreatePlatformAnnouncementRequestSchema,
  type CreatePlatformAnnouncementRequest,
} from '@academy/shared';
import { currentMonthlyPrice } from '../../common/platform-price';
import { platformCyclePrice } from '../payments/payments.service';
import { AnnouncementsService } from './announcements.service';

const ADMIN = '00000000-0000-4000-8000-000000000001';
const START = new Date('2026-12-31T00:00:00Z');
const END = new Date('2027-01-14T00:00:00Z');
const row = (over: object = {}) => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  title: 'First month free',
  message: 'Register in these two weeks',
  type: 'INFO',
  targetRole: 'ALL',
  isActive: true,
  startsAt: START,
  endsAt: END,
  createdAt: START,
  showOnLanding: true,
  showInApp: true,
  buttonLabel: null,
  buttonUrl: null,
  offerFreeMonths: 1,
  offerDiscountPercent: null,
  offerDiscountMonths: null,
  ...over,
});
const parse = (over: Partial<CreatePlatformAnnouncementRequest> = {}) =>
  CreatePlatformAnnouncementRequestSchema.parse({
    title: 'First month free',
    message: 'Register in these two weeks',
    endsAt: END.toISOString(),
    offer: { freeMonths: 1, discountPercent: null, discountMonths: null },
    ...over,
  });

describe('AnnouncementsService', () => {
  let tx: any;
  let prisma: any;
  let audit: any;
  let service: AnnouncementsService;

  beforeEach(() => {
    tx = {
      platformAnnouncement: {
        create: vi.fn(async () => row()),
        update: vi.fn(async () => row({ isActive: false })),
        findUnique: vi.fn(async () => ({ id: row().id })),
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => [row()]),
      },
      tenantMembership: { findMany: vi.fn(async () => []) },
      guardian: { count: vi.fn(async () => 0) },
    };
    prisma = {
      withPlatformAdminTransaction: vi.fn((_o: any, cb: any) => cb(tx)),
      withPortalUserTransaction: vi.fn((_o: any, cb: any) => cb(tx)),
      saaSPlan: { findMany: vi.fn(async () => []) },
      platformAnnouncement: { findMany: vi.fn(async () => [row()]) },
    };
    audit = { logEvent: vi.fn() };
    service = new AnnouncementsService(prisma, audit);
  });

  it('saves an offer with its period, and refuses a second one in the same period', async () => {
    await expect(service.create(ADMIN, parse())).resolves.toMatchObject({
      offer: { freeMonths: 1, discountPercent: null, discountMonths: null },
    });
    expect(tx.platformAnnouncement.create.mock.calls[0][0].data).toMatchObject({
      endsAt: END,
      offerFreeMonths: 1,
      offerDiscountPercent: null,
    });
    expect(audit.logEvent).toHaveBeenCalledTimes(1);

    tx.platformAnnouncement.findFirst.mockResolvedValueOnce({ title: 'Winter' });
    await expect(service.create(ADMIN, parse())).rejects.toThrow(/Winter/);
  });

  it('stopping an offer needs no check against the others, and changes nothing else', async () => {
    await service.update(ADMIN, row().id, { isActive: false });
    expect(tx.platformAnnouncement.findFirst).not.toHaveBeenCalled();
    expect(tx.platformAnnouncement.update.mock.calls[0][0].data).toEqual({ isActive: false });
    tx.platformAnnouncement.findUnique.mockResolvedValueOnce(null);
    await expect(service.update(ADMIN, row().id, {})).rejects.toThrow('not found');
  });

  it('explains a rule the database refused', async () => {
    tx.platformAnnouncement.create.mockRejectedValueOnce(
      new Error('violates check constraint "platform_announcements_period"'),
    );
    await expect(service.create(ADMIN, parse())).rejects.toThrow(
      'The announcement must end after it starts',
    );
  });

  it('answers visitors from memory, and at once after a change', async () => {
    prisma.saaSPlan.findMany.mockResolvedValue([
      { code: 'CUSTOM', priceMonthly: 0, priceYearly: 0 },
      { code: 'PRO', priceMonthly: 1299, priceYearly: 12990 },
      { code: 'STARTER', priceMonthly: 499, priceYearly: 4990 },
    ]);
    const info = await service.getPublicInfo();
    expect(info.plans.map((p) => p.code)).toEqual(['STARTER', 'PRO', 'CUSTOM']);
    expect(info.offer).toMatchObject({ freeMonths: 1, endsAt: END.toISOString() });
    expect(info.announcements[0]).not.toHaveProperty('targetRole');
    await service.getPublicInfo();
    expect(prisma.saaSPlan.findMany).toHaveBeenCalledTimes(1);
    await service.update(ADMIN, row().id, { isActive: false });
    await service.getPublicInfo();
    expect(prisma.saaSPlan.findMany).toHaveBeenCalledTimes(2);
  });

  it('does not remember a failure', async () => {
    prisma.saaSPlan.findMany.mockRejectedValueOnce(new Error('database asleep'));
    await expect(service.getPublicInfo()).rejects.toThrow('asleep');
    await expect(service.getPublicInfo()).resolves.toMatchObject({ plans: [] });
  });

  it('shows a user what is for everyone and what is for them', async () => {
    tx.platformAnnouncement.findMany.mockResolvedValue([
      row({ id: 'all' }),
      row({ id: 'coach', targetRole: 'COACH' }),
      row({ id: 'admin', targetRole: 'ACADEMY_ADMIN' }),
      row({ id: 'guardian', targetRole: 'GUARDIAN' }),
    ]);
    tx.tenantMembership.findMany.mockResolvedValue([{ role: 'COACH' }]);
    tx.guardian.count.mockResolvedValue(1);
    const seen = await service.listForUser(ADMIN);
    expect(seen.map((a) => a.id)).toEqual(['all', 'coach', 'guardian']);
  });
});

describe('announcement request', () => {
  it('refuses unsafe links and half a discount', () => {
    for (const buttonUrl of [
      'javascript:alert(1)',
      '//evil.test',
      'http://plain.test',
      '/\\evil',
    ]) {
      expect(() => parse({ buttonLabel: 'Go', buttonUrl })).toThrow();
    }
    expect(parse({ buttonLabel: 'Go', buttonUrl: '/register' }).buttonUrl).toBe('/register');
    expect(() =>
      parse({ offer: { freeMonths: null, discountPercent: 20, discountMonths: null } }),
    ).toThrow();
    expect(() =>
      parse({ offer: { freeMonths: null, discountPercent: null, discountMonths: null } }),
    ).toThrow();
  });
});

describe("an offer's discount", () => {
  const day = (text: string) => new Date(`${text}T00:00:00Z`);

  it('lowers the price until it ends', () => {
    const sub = {
      negotiatedPrice: null,
      plan: { priceMonthly: 500 },
      discountPercent: 20,
      discountEndsAt: day('2027-04-30'),
    };
    expect(currentMonthlyPrice(sub, day('2027-03-01'))).toBe(400);
    expect(currentMonthlyPrice(sub, day('2027-05-01'))).toBe(500);
  });

  it('covers only the months that begin before it ends', () => {
    const cycle = (billingCycle: 'MONTHLY' | 'ANNUAL', from: string) =>
      platformCyclePrice({
        billingCycle,
        negotiatedPrice: 500,
        priceMonthly: 500,
        priceYearly: 5000,
        discount: { percent: 20, endsAt: day('2027-05-01') },
        from: day(from),
      }).amount;
    expect(cycle('MONTHLY', '2027-02-01')).toBe(400);
    expect(cycle('MONTHLY', '2027-05-01')).toBe(500);
    // Three of the twelve months: 6000 − 3 × 100.
    expect(cycle('ANNUAL', '2027-02-01')).toBe(5700);
  });
});
