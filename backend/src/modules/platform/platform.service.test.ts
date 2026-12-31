import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PlatformService } from './platform.service';
import { PlatformMetricsService } from './platform-metrics.service';
import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { HealthService } from '../health/health.service';

type MockFn = ReturnType<typeof vi.fn>;

interface MockPlatformTx {
  tenant: {
    count: MockFn;
    findMany: MockFn;
    findUnique: MockFn;
    update: MockFn;
  };
  player: { count: MockFn };
  user: {
    count: MockFn;
    findMany: MockFn;
    findUnique: MockFn;
    findUniqueOrThrow: MockFn;
    update: MockFn;
    create: MockFn;
  };
  branch: { count: MockFn };
  attendanceSession: { count: MockFn };
  tenantMembership: { count: MockFn };
  guardian: { count: MockFn };
  tenantSubscription: {
    count: MockFn;
    findMany: MockFn;
    update: MockFn;
    upsert: MockFn;
  };
  saaSInvoice: {
    aggregate: MockFn;
    count: MockFn;
  };
  refreshToken: { updateMany: MockFn };
  saaSPlan: { findMany: MockFn; findUnique: MockFn; update: MockFn; create: MockFn };
  auditLog: { findMany: MockFn; create: MockFn; count: MockFn };
  academyApplication: { findUnique: MockFn; findUniqueOrThrow: MockFn; update: MockFn };
  $queryRaw: MockFn;
  $executeRaw: MockFn;
}

/** SQL text of a tagged-template raw-query mock call. */
const sqlText = (call: unknown[] | undefined): string => ((call?.[0] ?? []) as string[]).join('?');

describe('PlatformService', () => {
  let service: PlatformService;
  let mockTx: MockPlatformTx;
  let mockPrisma: { withPlatformAdminTransaction: MockFn; $executeRaw: MockFn };
  let mockAudit: { logEvent: MockFn; recordEvent: MockFn };
  let mockHealth: { getPlatformHealth: MockFn };
  let mockNotifications: { createNotification: MockFn; notifyPlatformStaff: MockFn };
  let mockEmail: {
    sendPlatformAdminInvite: MockFn;
    sendAcademyApproved: MockFn;
    sendAcademyRejected: MockFn;
    sendAccountCreated?: MockFn;
  };

  const actorUserId = '00000000-0000-4000-8000-000000000001';
  const academyId = '00000000-0000-4000-8000-000000000101';
  const targetUserId = '00000000-0000-4000-8000-000000000002';

  beforeEach(() => {
    mockTx = {
      tenant: {
        count: vi.fn().mockResolvedValue(5),
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      player: { count: vi.fn().mockResolvedValue(120) },
      user: {
        count: vi.fn().mockResolvedValue(40),
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      branch: { count: vi.fn().mockResolvedValue(8) },
      attendanceSession: { count: vi.fn().mockResolvedValue(350) },
      tenantMembership: { count: vi.fn().mockResolvedValue(15) },
      guardian: { count: vi.fn().mockResolvedValue(85) },
      tenantSubscription: {
        count: vi.fn().mockResolvedValue(5),
        findMany: vi.fn().mockResolvedValue([
          {
            negotiatedPrice: 1299,
            plan: { priceMonthly: 1299 },
          },
        ]),
        update: vi.fn(),
        upsert: vi.fn(),
      },
      saaSInvoice: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 6495 } }),
        count: vi.fn().mockResolvedValue(2),
      },
      refreshToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 3 }),
      },
      saaSPlan: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      auditLog: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: '00000000-0000-4000-8000-000000000999' }),
        count: vi.fn().mockResolvedValue(0),
      },
      academyApplication: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
      $queryRaw: vi.fn(),
      $executeRaw: vi.fn().mockResolvedValue(1),
    };

    mockPrisma = {
      withPlatformAdminTransaction: vi.fn(async (_opts, fn) => fn(mockTx)),
      $executeRaw: vi.fn().mockResolvedValue(1),
    };

    mockAudit = {
      logEvent: vi.fn().mockResolvedValue(undefined),
      recordEvent: vi.fn().mockResolvedValue('00000000-0000-4000-8000-000000000999'),
    };
    mockHealth = {
      getPlatformHealth: vi.fn().mockResolvedValue('HEALTHY'),
    };
    mockNotifications = {
      createNotification: vi.fn().mockResolvedValue({ id: 'notif-1' }),
      notifyPlatformStaff: vi.fn().mockResolvedValue(1),
    };
    mockEmail = {
      sendPlatformAdminInvite: vi.fn().mockResolvedValue(true),
      sendAcademyApproved: vi.fn().mockResolvedValue(true),
      sendAcademyRejected: vi.fn().mockResolvedValue(true),
    };

    service = new PlatformService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      mockHealth as unknown as HealthService,
      mockNotifications as any,
      mockEmail as any,
      new PlatformMetricsService(
        mockPrisma as unknown as PrismaService,
        mockHealth as unknown as HealthService,
      ),
    );
  });

  describe('getOverviewMetrics', () => {
    it('aggregates platform-wide metrics with MRR and real database counts', async () => {
      const metrics = await service.getOverviewMetrics(actorUserId);
      expect(metrics.totalAcademies).toBe(5);
      expect(metrics.totalPlayers).toBe(120);
      expect(metrics.totalBranches).toBe(8);
      expect(metrics.totalGuardians).toBe(85);
      expect(metrics.mrr).toBe(1299);
      expect(metrics.collectedRevenue).toBe(6495);
      expect(metrics.systemHealth).toBe('HEALTHY');
    });
  });

  describe('SaaS plans from the form (owner decision 2026-11-29)', () => {
    const planRow = {
      id: '00000000-0000-4000-8000-0000000000a1',
      code: 'SCHOOL',
      name: 'Schools',
      description: null,
      priceMonthly: 300,
      priceYearly: 3000,
      currency: 'EGP',
      maxBranches: 2,
      maxPlayers: 120,
      maxCoaches: 6,
      features: {},
      isActive: true,
    };
    const createDto = {
      code: 'SCHOOL',
      name: 'Schools',
      priceMonthly: 300,
      priceYearly: 3000,
      maxBranches: 2,
      maxPlayers: 120,
      maxCoaches: 6,
    };

    it('adds a new plan with its own code and audits it', async () => {
      mockTx.saaSPlan.findUnique.mockResolvedValue(null);
      mockTx.saaSPlan.create.mockResolvedValue(planRow);

      const plan = await service.createSaaSPlan(actorUserId, createDto);

      expect(plan).toMatchObject({ code: 'SCHOOL', priceMonthly: 300, isActive: true });
      expect(mockTx.saaSPlan.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ code: 'SCHOOL', description: null, maxPlayers: 120 }),
      });
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PLATFORM_SAAS_PLAN_CREATE' }),
        expect.anything(),
      );
    });

    it('refuses a code that already exists (409)', async () => {
      mockTx.saaSPlan.findUnique.mockResolvedValue(planRow);
      await expect(service.createSaaSPlan(actorUserId, createDto)).rejects.toMatchObject({
        status: 409,
      });
      expect(mockTx.saaSPlan.create).not.toHaveBeenCalled();
    });

    it('changes only the fields sent: a partial edit keeps the prices', async () => {
      mockTx.saaSPlan.findUnique.mockResolvedValue(planRow);
      mockTx.saaSPlan.update.mockResolvedValue({ ...planRow, isActive: false });

      await service.updateSaaSPlan(actorUserId, 'SCHOOL', { isActive: false });

      const data = mockTx.saaSPlan.update.mock.calls[0]?.[0].data;
      expect(data.isActive).toBe(false);
      expect(data.priceMonthly).toBeUndefined();
      expect(data.priceYearly).toBeUndefined();
    });

    it('does not move an academy to a disabled plan', async () => {
      mockTx.tenant.findUnique.mockResolvedValue({
        id: '00000000-0000-4000-8000-0000000000b1',
        subscription: { planCode: 'PRO', plan: {} },
      });
      mockTx.saaSPlan.findUnique.mockResolvedValue({ ...planRow, isActive: false });

      await expect(
        service.updateTenantSubscription(actorUserId, '00000000-0000-4000-8000-0000000000b1', {
          planCode: 'SCHOOL',
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect(mockTx.tenantSubscription.upsert).not.toHaveBeenCalled();
    });
  });

  describe('revokeUserSessions', () => {
    it('ends the sessions through platform_revoke_user_sessions and logs the forced logout', async () => {
      mockTx.user.findUnique.mockResolvedValue({ id: targetUserId, email: 'user@example.com' });
      mockTx.$queryRaw.mockResolvedValue([{ count: 3 }]);

      const res = await service.revokeUserSessions(actorUserId, targetUserId);

      expect(res).toEqual({ success: true, revokedCount: 3 });
      // K13b ordering (version bump, then revocation) and the platform rules live in the database function (S6):
      // the service never writes users.session_version or refresh tokens itself.
      expect(sqlText(mockTx.$queryRaw.mock.calls[0])).toContain(
        'public.platform_revoke_user_sessions',
      );
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([targetUserId]);
      expect(mockTx.user.update).not.toHaveBeenCalled();
      expect(mockTx.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PLATFORM_USER_FORCE_LOGOUT', resourceId: targetUserId }),
        expect.anything(),
      );
    });

    it('maps the database owner rule to 403', async () => {
      mockTx.user.findUnique.mockResolvedValue({ id: targetUserId, email: 'u@example.com' });
      mockTx.$queryRaw.mockRejectedValue(
        new Error('Raw query failed. Message: `ERROR: PLATFORM_OWNER_REQUIRED`'),
      );
      await expect(service.revokeUserSessions(actorUserId, targetUserId)).rejects.toThrow(
        'Only a Platform Owner can perform this action',
      );
    });
  });

  describe('eraseUser (owner decision 2026-12-28)', () => {
    it('erases through platform_erase_user after the e-mail is typed again, and logs a masked address', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: targetUserId,
        email: 'Sara.Coach@gmail.com',
        erasedAt: null,
      });
      mockTx.$queryRaw.mockResolvedValue([{ erased_at: new Date('2026-12-28T18:00:00Z') }]);

      const res = await service.eraseUser(actorUserId, targetUserId, {
        confirmEmail: 'sara.coach@gmail.com',
        reason: 'Left the academy',
      });

      expect(res).toEqual({ success: true, erasedAt: '2026-12-28T18:00:00.000Z' });
      expect(sqlText(mockTx.$queryRaw.mock.calls[0])).toContain('public.platform_erase_user');
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([targetUserId, 'Left the academy']);
      // The service never rewrites the user row itself: the database function does it in one transaction.
      expect(mockTx.user.update).not.toHaveBeenCalled();
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLATFORM_USER_ERASED',
          resourceId: targetUserId,
          metadata: { targetEmail: 'S***@gmail.com', reason: 'Left the academy' },
        }),
        expect.anything(),
      );
    });

    it('refuses when the typed e-mail does not match, before touching anything', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: targetUserId,
        email: 'a@b.com',
        erasedAt: null,
      });
      await expect(
        service.eraseUser(actorUserId, targetUserId, { confirmEmail: 'x@b.com', reason: 'test' }),
      ).rejects.toThrow('The typed e-mail does not match the account');
      expect(mockTx.$queryRaw).not.toHaveBeenCalled();
    });

    it('maps the database rules to clear errors', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: targetUserId,
        email: 'a@b.com',
        erasedAt: null,
      });
      mockTx.$queryRaw.mockRejectedValueOnce(
        new Error('Raw query failed. Message: `ERROR: CANNOT_ERASE_PLATFORM_STAFF`'),
      );
      await expect(
        service.eraseUser(actorUserId, targetUserId, { confirmEmail: 'a@b.com', reason: 'test' }),
      ).rejects.toThrow('Remove the platform owner or administrator role first');
      mockTx.$queryRaw.mockRejectedValueOnce(
        new Error('Raw query failed. Message: `ERROR: PLATFORM_OWNER_REQUIRED`'),
      );
      await expect(
        service.eraseUser(actorUserId, targetUserId, { confirmEmail: 'a@b.com', reason: 'test' }),
      ).rejects.toThrow('Only a Platform Owner can perform this action');
    });
  });

  describe('updateUserSecurityPolicy', () => {
    const updatedUser = {
      id: targetUserId,
      email: 'bad.actor@example.com',
      name: 'Bad Actor',
      phone: null,
      isPlatformSuperAdmin: false,
      mustResetPassword: true,
      isSuspended: true,
      suspendedReason: 'Suspicious credential activity',
      createdAt: new Date(),
      memberships: [],
      _count: { refreshTokens: 0 },
    };

    it('suspends and forces a reset through platform_update_user_security', async () => {
      mockTx.user.findUnique.mockResolvedValue({ id: targetUserId });
      mockTx.$queryRaw.mockResolvedValue([
        { must_reset_password: true, is_suspended: true, session_version: 1 },
      ]);
      mockTx.user.findUniqueOrThrow.mockResolvedValue(updatedUser);

      const res = await service.updateUserSecurityPolicy(actorUserId, targetUserId, {
        mustResetPassword: true,
        isSuspended: true,
        reason: 'Suspicious credential activity',
      });

      expect(res.mustResetPassword).toBe(true);
      expect(res.isSuspended).toBe(true);
      expect(sqlText(mockTx.$queryRaw.mock.calls[0])).toContain(
        'public.platform_update_user_security',
      );
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
        targetUserId,
        true,
        true,
        'Suspicious credential activity',
      ]);
      expect(mockTx.user.update).not.toHaveBeenCalled();
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLATFORM_USER_SECURITY_POLICY_UPDATE',
          resourceType: 'User',
        }),
        expect.anything(),
      );
    });

    it('passes NULL for the fields that are not being changed', async () => {
      mockTx.user.findUnique.mockResolvedValue({ id: targetUserId });
      mockTx.$queryRaw.mockResolvedValue([{}]);
      mockTx.user.findUniqueOrThrow.mockResolvedValue({ ...updatedUser, isSuspended: false });
      await service.updateUserSecurityPolicy(actorUserId, targetUserId, {
        mustResetPassword: true,
      });
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([targetUserId, true, null, null]);
    });
  });

  describe('requestSupportAccess', () => {
    it('grants time-limited support session and records the audited grant', async () => {
      mockTx.tenant.findUnique.mockResolvedValue({
        id: academyId,
        name: 'Stars Academy',
        status: 'ACTIVE',
      });

      const res = await service.requestSupportAccess(actorUserId, academyId, {
        reason: 'Investigating billing discrepancy for October invoices',
      });

      expect(res.authorized).toBe(true);
      expect(res.tenantId).toBe(academyId);
      expect(res.tenantName).toBe('Stars Academy');
      expect(res.reason).toContain('Investigating billing discrepancy');
      expect(res.auditLogId).toBe('00000000-0000-4000-8000-000000000999');
      // Written through append_audit_log (recordEvent throws if it cannot be written); no direct insert.
      expect(mockAudit.recordEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: academyId,
          actorUserId,
          action: 'PLATFORM_SUPPORT_SESSION_STARTED',
          resourceType: 'Tenant',
        }),
      );
      expect(mockTx.auditLog.create).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when academy does not exist', async () => {
      mockTx.tenant.findUnique.mockResolvedValue(null);

      await expect(
        service.requestSupportAccess(actorUserId, academyId, {
          reason: 'Valid justification with at least 10 characters',
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('accounts created with a first password (owner decision 2026-11-28)', () => {
    const password = 'Temp#Pass123';
    let provisioning: PlatformService;
    let fakeHash: MockFn;

    beforeEach(() => {
      fakeHash = vi.fn().mockResolvedValue('$argon2id$v=19$fake');
      (mockPrisma as Record<string, unknown>).user = {
        findUnique: vi.fn().mockResolvedValue({ name: 'Platform Owner' }),
      };
      mockEmail.sendAccountCreated = vi.fn().mockResolvedValue({ delivered: true, status: 'SENT' });
      provisioning = new PlatformService(
        mockPrisma as unknown as PrismaService,
        mockAudit as unknown as AuditService,
        mockHealth as unknown as HealthService,
        mockNotifications as any,
        mockEmail as any,
        new PlatformMetricsService(
          mockPrisma as unknown as PrismaService,
          mockHealth as unknown as HealthService,
        ),
        undefined,
        undefined,
        { hash: fakeHash } as any,
      );
    });

    describe('a new academy with its owner (owner decision 2026-11-29)', () => {
      const dto = {
        academyName: 'Nile Stars',
        academySlug: 'nile-stars',
        sport: 'FOOTBALL' as const,
        academyPhone: '01000000000',
        address: 'Giza',
        planCode: 'PRO',
        ownerName: 'Mona Owner',
        ownerEmail: 'mona@example.test',
        ownerPassword: password,
      };
      let tenantTx: { tenantSport: { upsert: MockFn } };

      beforeEach(() => {
        tenantTx = { tenantSport: { upsert: vi.fn().mockResolvedValue({}) } };
        (mockPrisma as Record<string, unknown>).withTenantTransaction = vi.fn(async (_o, fn) =>
          fn(tenantTx),
        );
      });

      it('creates the owner account, then the academy, in one transaction and e-mails the owner', async () => {
        mockTx.$queryRaw
          .mockResolvedValueOnce([{ id: 'owner-user-id' }])
          .mockResolvedValueOnce([{ id: 'new-tenant-id' }]);

        const res = await provisioning.createAcademy(actorUserId, dto);

        expect(res).toMatchObject({
          success: true,
          tenantId: 'new-tenant-id',
          ownerUserId: 'owner-user-id',
          deliveryStatus: 'SENT',
        });
        expect(mockPrisma.withPlatformAdminTransaction).toHaveBeenCalledTimes(1);
        expect(sqlText(mockTx.$queryRaw.mock.calls[0])).toContain(
          'public.platform_provision_account',
        );
        expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
          'mona@example.test',
          'Mona Owner',
          null,
          '$argon2id$v=19$fake',
        ]);
        expect(sqlText(mockTx.$queryRaw.mock.calls[1])).toContain('public.platform_create_academy');
        expect(mockTx.$queryRaw.mock.calls[1]?.slice(1)).toEqual([
          'owner-user-id',
          'Nile Stars',
          'nile-stars',
          '01000000000',
          null,
          'Giza',
          'PRO',
        ]);
        expect(tenantTx.tenantSport.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: { tenantId: 'new-tenant-id', sport: 'FOOTBALL', isPrimary: true },
          }),
        );
        expect(mockEmail.sendAccountCreated).toHaveBeenCalledWith({
          to: 'mona@example.test',
          name: 'Mona Owner',
          password,
          role: 'OWNER',
          academyName: 'Nile Stars',
          createdByName: 'Platform Owner',
        });
        expect(mockAudit.logEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'PLATFORM_ACADEMY_CREATED',
            resourceId: 'new-tenant-id',
          }),
          expect.anything(),
        );
      });

      it('a taken academy link is a 409 and nothing is e-mailed', async () => {
        mockTx.$queryRaw
          .mockResolvedValueOnce([{ id: 'owner-user-id' }])
          .mockRejectedValueOnce(new Error('ERROR: ACADEMY_SLUG_TAKEN'));

        await expect(provisioning.createAcademy(actorUserId, dto)).rejects.toMatchObject({
          status: 409,
        });
        expect(mockEmail.sendAccountCreated).not.toHaveBeenCalled();
      });
    });

    it('creates a co-owner through platform_provision_account and e-mails the sign-in details', async () => {
      mockTx.user.findUnique.mockResolvedValueOnce({ id: actorUserId, isPlatformOwner: true });
      mockTx.$queryRaw.mockResolvedValue([{ id: 'new-owner-id' }]);

      const res = await provisioning.invitePlatformSuperAdmin(actorUserId, {
        email: ' CoOwner@Platform.sa ',
        name: 'Co Owner',
        role: 'PLATFORM_CO_OWNER',
        password,
      });

      expect(res).toMatchObject({ success: true, userId: 'new-owner-id', deliveryStatus: 'SENT' });
      expect(fakeHash).toHaveBeenCalledWith(password);
      expect(sqlText(mockTx.$queryRaw.mock.calls[0])).toContain(
        'public.platform_provision_account',
      );
      // The hash, never the password, reaches the database.
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
        'coowner@platform.sa',
        'Co Owner',
        '$argon2id$v=19$fake',
        'PLATFORM_OWNER',
      ]);
      expect(mockEmail.sendAccountCreated).toHaveBeenCalledWith({
        to: 'coowner@platform.sa',
        name: 'Co Owner',
        password,
        role: 'PLATFORM_CO_OWNER',
        createdByName: 'Platform Owner',
      });
      expect(mockEmail.sendPlatformAdminInvite).not.toHaveBeenCalled();
    });

    it('refuses an address that already has an account (409) and sends nothing', async () => {
      mockTx.user.findUnique.mockResolvedValueOnce({ id: actorUserId, isPlatformOwner: true });
      mockTx.$queryRaw.mockRejectedValue(new Error('ERROR: EMAIL_TAKEN'));

      await expect(
        provisioning.invitePlatformSuperAdmin(actorUserId, {
          email: 'o@platform.sa',
          name: 'O',
          role: 'SUPER_ADMIN',
          password,
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(mockEmail.sendAccountCreated).not.toHaveBeenCalled();
      expect(mockNotifications.createNotification).not.toHaveBeenCalled();
    });

    it('creates an academy member with an ACTIVE membership in that academy', async () => {
      mockTx.tenant.findUnique.mockResolvedValue({ id: academyId, name: 'Stars' });
      mockTx.$queryRaw.mockResolvedValue([{ id: 'new-member-id' }]);
      const membershipCreate = vi.fn().mockResolvedValue({ id: 'm-1' });
      (mockTx.tenantMembership as Record<string, unknown>).create = membershipCreate;

      const res = await provisioning.inviteUser(actorUserId, {
        email: 'owner@stars.example',
        name: 'Stars Owner',
        role: 'OWNER',
        tenantId: academyId,
        password,
      });

      expect(res).toMatchObject({ userId: 'new-member-id', emailDelivered: true });
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
        'owner@stars.example',
        'Stars Owner',
        null,
        '$argon2id$v=19$fake',
      ]);
      expect(membershipCreate).toHaveBeenCalledWith({
        data: {
          tenantId: academyId,
          userId: 'new-member-id',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
        },
      });
      expect(mockEmail.sendAccountCreated).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'OWNER', academyName: 'Stars', password }),
      );
    });
  });

  describe('reviewAcademyApplication', () => {
    const applicationId = '00000000-0000-4000-8000-0000000000aa';
    const application = (status: string) => ({
      id: applicationId,
      status,
      applicantUserId: targetUserId,
      academyName: 'Stars',
      academySlug: 'stars',
      provisionedTenantId: null,
      applicant: { name: 'A' },
    });

    it('gives the plan chosen at registration when the admin names none', async () => {
      mockTx.academyApplication.findUnique.mockResolvedValue({
        ...application('PENDING_REVIEW'),
        requestedPlanCode: 'ENTERPRISE',
      });
      mockTx.$queryRaw.mockResolvedValue([{ id: academyId }]);
      mockTx.academyApplication.findUniqueOrThrow.mockResolvedValue({
        ...application('APPROVED'),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await service.reviewAcademyApplication(actorUserId, applicationId, { status: 'APPROVED' });
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([applicationId, 'ENTERPRISE', null]);
    });

    it('refuses to approve a REJECTED application (decision B7)', async () => {
      mockTx.academyApplication.findUnique.mockResolvedValue(application('REJECTED'));
      await expect(
        service.reviewAcademyApplication(actorUserId, applicationId, {
          status: 'APPROVED',
        } as never),
      ).rejects.toThrow('A rejected application cannot be approved');
      expect(mockTx.$queryRaw).not.toHaveBeenCalled();
    });

    it('provisions through platform_approve_academy_application', async () => {
      mockTx.academyApplication.findUnique.mockResolvedValue(application('PENDING_REVIEW'));
      mockTx.$queryRaw.mockResolvedValue([{ id: academyId }]);
      mockTx.academyApplication.findUniqueOrThrow.mockResolvedValue({
        ...application('APPROVED'),
        provisionedTenantId: academyId,
        sport: 'FOOTBALL',
        city: null,
        contactEmail: 'a@example.com',
        contactPhone: null,
        notes: null,
        reviewNotes: null,
        reviewedByUserId: actorUserId,
        reviewedBy: { name: 'Ms AM' },
        reviewedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await service.reviewAcademyApplication(actorUserId, applicationId, {
        status: 'APPROVED',
        initialPlanCode: 'PRO',
      } as never);

      expect(res.status).toBe('APPROVED');
      expect(sqlText(mockTx.$queryRaw.mock.calls[0])).toContain(
        'public.platform_approve_academy_application',
      );
      expect(mockTx.$queryRaw.mock.calls[0]?.slice(1)).toEqual([applicationId, 'PRO', null]);
      expect(mockTx.academyApplication.update).not.toHaveBeenCalled();
      expect(mockNotifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: targetUserId,
          senderUserId: actorUserId,
          tenantId: academyId,
        }),
      );
      // The other platform admins learn who approved it (owner decision 2026-11-29); the reviewer is not notified.
      expect(res.reviewedByName).toBe('Ms AM');
      expect(mockNotifications.notifyPlatformStaff).toHaveBeenCalledWith(
        expect.objectContaining({
          exceptUserId: actorUserId,
          title: 'Academy application reviewed',
          body: expect.stringContaining('was approved by Ms AM'),
        }),
      );
    });
  });

  it('gives the logo of an approved application to the new academy', async () => {
    const app = {
      id: 'app-1',
      status: 'PENDING_REVIEW',
      applicantUserId: targetUserId,
      academyName: 'Stars',
      academySlug: 'stars',
      provisionedTenantId: null,
      applicant: { name: 'A' },
      brandColor: '#c8102e',
      logo: { id: 'logo-1' },
    };
    const academyLogo = { update: vi.fn() };
    const tenant = { update: vi.fn() };
    Object.assign(mockTx, { academyLogo, tenant: { ...mockTx.tenant, ...tenant } });
    mockTx.academyApplication.findUnique.mockResolvedValue(app);
    mockTx.$queryRaw.mockResolvedValue([{ id: academyId }]);
    mockTx.academyApplication.findUniqueOrThrow.mockResolvedValue({
      ...app,
      status: 'APPROVED',
      sport: 'FOOTBALL',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.reviewAcademyApplication(actorUserId, 'app-1', {
      status: 'APPROVED',
    } as never);

    expect(result.logoUrl).toBe('/v1/academy-logos/logo-1');
    expect(academyLogo.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'logo-1' },
      data: { tenantId: academyId, applicationId: null },
    });
    expect(tenant.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: academyId },
      data: { logoUrl: '/v1/academy-logos/logo-1' },
    });
    expect(tenant.update.mock.calls[1]?.[0]).toMatchObject({
      where: { id: academyId },
      data: { brandColor: '#c8102e' },
    });
  });

  describe('updatePlatformAdminRole', () => {
    it('prevents removing the last active platform owner', async () => {
      mockTx.user.findUnique
        .mockResolvedValueOnce({ id: actorUserId, isPlatformOwner: true }) // actor
        .mockResolvedValueOnce({
          id: targetUserId,
          email: 'lastowner@platform.sa',
          isPlatformOwner: true,
          isPlatformSuperAdmin: true,
        }); // target

      mockTx.user.count = vi.fn().mockResolvedValue(0); // 0 remaining owners

      await expect(
        service.updatePlatformAdminRole(actorUserId, targetUserId, {
          role: 'SUPER_ADMIN',
        }),
      ).rejects.toThrow('Cannot remove the last active platform owner');
    });
  });

  describe('getStorageMetrics', () => {
    it('retrieves live database size, table count, and operational metrics', async () => {
      (mockTx as any).$queryRaw = vi
        .fn()
        .mockResolvedValueOnce([{ db_size: 13596351 }]) // db size
        .mockResolvedValueOnce([{ count: 34 }]) // total tables
        .mockResolvedValueOnce([
          {
            table_name: 'audit_logs',
            row_count: 376,
            total_bytes: 237568,
            table_bytes: 106496,
            index_bytes: 98304,
          },
          {
            table_name: 'refresh_tokens',
            row_count: 150,
            total_bytes: 188416,
            table_bytes: 57344,
            index_bytes: 98304,
          },
        ]);
      mockTx.auditLog.count = vi.fn().mockResolvedValue(376);

      const metrics = await service.getStorageMetrics(actorUserId);

      expect(metrics.databaseSizeBytes).toBe(13596351);
      expect(metrics.totalTables).toBe(34);
      expect(metrics.tables.length).toBe(2);
      expect(metrics.tables[0]?.tableName).toBe('audit_logs');
      expect(metrics.tables[0]?.tableBytes).toBe(106496);
      expect(metrics.auditLogsCount).toBe(376);
      expect(metrics.cacheStatus).toBe('IN_MEMORY');
      expect(metrics.redisAvailable).toBe(false);
    });

    it('reports connected Redis status when RedisService is provided', async () => {
      (mockTx as any).$queryRaw = vi
        .fn()
        .mockResolvedValueOnce([{ db_size: 20000000 }])
        .mockResolvedValueOnce([{ count: 34 }])
        .mockResolvedValueOnce([]);
      mockTx.auditLog.count = vi.fn().mockResolvedValue(100);

      const mockRedisService = {
        getCacheMetrics: vi.fn().mockResolvedValue({
          isAvailable: true,
          status: 'CONNECTED',
          keyCount: 42,
        }),
      };

      const customService = new PlatformService(
        mockPrisma as any,
        mockAudit as any,
        mockHealth as any,
        mockNotifications as any,
        mockEmail as any,
        new PlatformMetricsService(mockPrisma as any, mockHealth as any),
        mockRedisService as any,
      );

      const metrics = await customService.getStorageMetrics(actorUserId);
      expect(metrics.cacheStatus).toBe('CONNECTED');
      expect(metrics.cacheKeysCount).toBe(42);
      expect(metrics.redisAvailable).toBe(true);
    });
  });

  describe('executeStorageMaintenance (K5)', () => {
    it('purges expired tokens and retains append-only audit logs instead of aborting', async () => {
      const deleteTokens = vi.fn().mockResolvedValue({ count: 4 });
      (mockTx.refreshToken as unknown as { deleteMany: MockFn }).deleteMany = deleteTokens;
      const deleteLogs = vi.fn();
      (mockTx.auditLog as unknown as { deleteMany: MockFn }).deleteMany = deleteLogs;
      mockTx.auditLog.count.mockResolvedValue(12);

      const res = await service.executeStorageMaintenance(actorUserId, {
        purgeExpiredTokens: true,
        archiveOperationalLogsOlderThanDays: 90,
      } as never);

      expect(res).toMatchObject({ success: true, purgedTokensCount: 4, purgedLogsCount: 0 });
      expect(res.message).toContain('12 aged operational logs were retained');
      expect(deleteTokens).toHaveBeenCalled();
      expect(deleteLogs).not.toHaveBeenCalled();
    });
  });
});
