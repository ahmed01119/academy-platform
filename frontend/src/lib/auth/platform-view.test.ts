import { describe, expect, it } from 'vitest';
import { Permission, type TenantMembershipSummary, type UserSummary } from '@academy/shared';
import { can } from './permissions';

const platformOwner = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'owner@example.com',
  name: 'Owner',
  isEmailVerified: true,
  isPlatformSuperAdmin: true,
  isPlatformOwner: true,
  createdAt: '2026-01-01T00:00:00.000Z',
} as UserSummary;

const openedAcademy: TenantMembershipSummary = {
  id: '00000000-0000-4000-8000-000000000201',
  tenantId: '00000000-0000-4000-8000-000000000201',
  tenantName: 'Stars',
  tenantSlug: 'stars',
  role: 'MANAGER',
  status: 'ACTIVE',
  platformView: true,
};

describe('platform staff inside an academy (owner decision 2026-11-28)', () => {
  it('manages the academy and corrects attendance, but never takes attendance or handles money', () => {
    for (const allowed of [
      Permission.PLAYERS_CREATE,
      Permission.STAFF_MANAGE,
      Permission.GROUPS_MANAGE,
      Permission.BRANCHES_MANAGE,
      Permission.ATTENDANCE_READ,
      Permission.ATTENDANCE_CORRECT,
      Permission.REPORTS_READ,
      Permission.PAYMENTS_READ,
    ]) {
      expect(can(platformOwner, openedAcademy, allowed), allowed).toBe(true);
    }
    for (const blocked of [
      Permission.ATTENDANCE_MARK,
      Permission.ATTENDANCE_CLOSE,
      Permission.PAYMENTS_CREATE,
      Permission.SESSION_CASHIER_CLOSE,
    ]) {
      expect(can(platformOwner, openedAcademy, blocked), blocked).toBe(false);
    }
  });

  it('keeps the real role when the platform owner is also a member of the academy', () => {
    const asMember = { ...openedAcademy, role: 'OWNER' as const, platformView: undefined };
    expect(can(platformOwner, asMember, Permission.ATTENDANCE_MARK)).toBe(true);
  });
});
