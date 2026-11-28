import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { Permission, PLATFORM_STAFF_ACADEMY_PERMISSIONS } from '@academy/shared';
import { TenantGuard } from './tenant.guard';
import { PermissionsGuard } from './permissions.guard';
import type { PrismaService } from '../../database/prisma.service';

const TENANT = '00000000-0000-4000-8000-000000000201';
const ADMIN = '00000000-0000-4000-8000-000000000301';

function contextFor(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function prismaWith(membership: unknown, tenant: unknown) {
  const tx = {
    tenantMembership: { findUnique: vi.fn().mockResolvedValue(membership) },
    tenant: { findUnique: vi.fn().mockResolvedValue(tenant) },
  };
  return {
    withAuthLookupTransaction: vi.fn(async (_o: unknown, fn: (t: typeof tx) => unknown) => fn(tx)),
    withPlatformAdminTransaction: vi.fn(async (_o: unknown, fn: (t: typeof tx) => unknown) =>
      fn(tx),
    ),
  } as unknown as PrismaService;
}

const academy = { id: TENANT, name: 'Stars', slug: 'stars', currency: 'EGP' };

describe('platform staff inside an academy (owner decision 2026-11-28)', () => {
  it('lets the platform owner open an academy they are not a member of, with the platform-staff permissions', async () => {
    const request: Record<string, any> = {
      user: { id: ADMIN, isPlatformOwner: true },
      headers: { 'x-tenant-id': TENANT },
      cookies: {},
      query: {},
      params: {},
    };
    await expect(
      new TenantGuard(prismaWith(null, academy)).canActivate(contextFor(request)),
    ).resolves.toBe(true);
    expect(request.tenantContext).toMatchObject({
      tenantId: TENANT,
      actorUserId: ADMIN,
      role: 'MANAGER',
      platformView: true,
    });
    expect(request.tenantContext.permissions).not.toContain(Permission.ATTENDANCE_MARK);
    expect(request.tenantMembership).toMatchObject({ platformView: true, status: 'ACTIVE' });
  });

  it('opens a suspended academy too (the platform manages it)', async () => {
    const request: Record<string, any> = {
      user: { id: ADMIN, isPlatformSuperAdmin: true },
      headers: { 'x-tenant-id': TENANT },
      cookies: {},
      query: {},
      params: {},
    };
    await expect(
      new TenantGuard(prismaWith(null, { ...academy, status: 'SUSPENDED' })).canActivate(
        contextFor(request),
      ),
    ).resolves.toBe(true);
  });

  it('still refuses a user who is neither a member nor platform staff, and an unknown academy', async () => {
    const outsider = {
      user: { id: ADMIN },
      headers: { 'x-tenant-id': TENANT },
      cookies: {},
      query: {},
      params: {},
    };
    await expect(
      new TenantGuard(prismaWith(null, academy)).canActivate(contextFor(outsider)),
    ).rejects.toThrow(ForbiddenException);

    const staffUnknown = { ...outsider, user: { id: ADMIN, isPlatformOwner: true } };
    await expect(
      new TenantGuard(prismaWith(null, null)).canActivate(contextFor(staffUnknown)),
    ).rejects.toThrow(ForbiddenException);
  });

  it('never lets platform staff take attendance or handle money, but lets them correct and manage', () => {
    const guardFor = (required: Permission[]) =>
      new PermissionsGuard({
        getAllAndOverride: () => required,
      } as unknown as Reflector).canActivate(
        contextFor({ tenantMembership: { role: 'MANAGER', platformView: true } }),
      );

    for (const blocked of [
      Permission.ATTENDANCE_MARK,
      Permission.ATTENDANCE_CLOSE,
      Permission.PAYMENTS_CREATE,
      Permission.PAYMENTS_REFUND,
      Permission.SESSION_EXPENSES_CREATE,
      Permission.SESSION_CASHIER_CLOSE,
    ]) {
      expect(() => guardFor([blocked])).toThrow(ForbiddenException);
    }
    for (const allowed of [
      Permission.ATTENDANCE_CORRECT,
      Permission.ATTENDANCE_READ,
      Permission.PLAYERS_CREATE,
      Permission.STAFF_MANAGE,
      Permission.GROUPS_MANAGE,
      Permission.BRANCHES_MANAGE,
      Permission.PAYMENTS_READ,
      Permission.REPORTS_READ,
    ]) {
      expect(guardFor([allowed])).toBe(true);
      expect(PLATFORM_STAFF_ACADEMY_PERMISSIONS).toContain(allowed);
    }
  });
});
