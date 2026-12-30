import { describe, expect, it, vi, beforeEach } from 'vitest';
import { TenancyService } from './tenancy.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { TenantRole } from '@academy/shared';
import type { PrismaService } from '../database/prisma.service';
import type { TokenService } from '../auth/token.service';
import type { PasswordService } from '../auth/password.service';
import type { AuditService } from '../audit/audit.service';

type MockFn = ReturnType<typeof vi.fn>;

interface MockPrisma {
  tenantMembership: {
    findMany: MockFn;
    findFirst: MockFn;
    update: MockFn;
    upsert: MockFn;
  };
  refreshToken: {
    updateMany: MockFn;
  };
  branch: {
    findFirst: MockFn;
    findMany: MockFn;
  };
  invitation: {
    findFirst: MockFn;
    create: MockFn;
    update: MockFn;
    updateMany: MockFn;
  };
  user: {
    findUnique: MockFn;
    create: MockFn;
    update: MockFn;
  };
  tenant: {
    findUnique: MockFn;
  };
  $queryRaw: MockFn;
  $executeRaw: MockFn;
  $transaction: MockFn;
  withTenantTransaction: MockFn;
  withAuthLookupTransaction: MockFn;
}

interface MockToken {
  generateSecureRandomString: MockFn;
  hashToken: MockFn;
  revokeAllUserTokens: MockFn;
}

interface MockPassword {
  hash: MockFn;
}

interface MockAudit {
  logEvent: MockFn;
}

interface MockEmail {
  sendStaffInvite: MockFn;
}

describe('TenancyService', () => {
  let service: TenancyService;
  let mockPrisma: MockPrisma;
  let mockToken: MockToken;
  let mockPassword: MockPassword;
  let mockAudit: MockAudit;
  let mockEmail: MockEmail;

  beforeEach(() => {
    mockPrisma = {
      tenantMembership: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
      },
      refreshToken: {
        updateMany: vi.fn(),
      },
      branch: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      invitation: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
      },
      tenant: {
        findUnique: vi.fn(),
      },
      $queryRaw: vi.fn().mockResolvedValue([
        {
          invitation_id: 'inv-1',
          tenant_id: 'tenant-1',
          tenant_name: 'Academy',
          role: 'COACH',
          branch_id: null,
          membership_id: 'membership-1',
        },
      ]),
      $executeRaw: vi.fn().mockResolvedValue(1),
      $transaction: vi.fn().mockImplementation((fn) => fn(mockPrisma)),
      withTenantTransaction: vi.fn().mockImplementation((_opts, fn) => fn(mockPrisma)),
      withAuthLookupTransaction: vi.fn().mockImplementation((_opts, fn) => fn(mockPrisma)),
    };

    mockToken = {
      generateSecureRandomString: vi.fn().mockReturnValue('invitation-token-32-chars-long'),
      hashToken: vi.fn().mockReturnValue('hashed-invitation-token'),
      revokeAllUserTokens: vi.fn().mockResolvedValue(undefined),
    };

    mockPassword = {
      hash: vi.fn().mockResolvedValue('argon2id$mock$hash'),
    };

    mockAudit = {
      logEvent: vi.fn().mockResolvedValue(undefined),
    };

    mockEmail = {
      sendStaffInvite: vi.fn().mockResolvedValue({ delivered: true, status: 'SENT' }),
    };

    service = new TenancyService(
      mockPrisma as unknown as PrismaService,
      mockToken as unknown as TokenService,
      mockPassword as unknown as PasswordService,
      mockAudit as unknown as AuditService,
      mockEmail as unknown as any,
    );
  });

  describe('switchTenant', () => {
    it('throws ForbiddenException if user has no active membership in target tenant', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue(null);

      await expect(service.switchTenant('user-1', 'tenant-unauthorized')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('returns membership summary on valid tenant switch', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue({
        id: 'mem-1',
        tenantId: 'tenant-1',
        role: TenantRole.COACH,
        status: 'ACTIVE',
        branchId: 'branch-1',
        tenant: { name: 'Al Ahly Academy', slug: 'al-ahly' },
        branch: { name: 'Nasr City Branch' },
      });

      const result = await service.switchTenant('user-1', 'tenant-1');
      expect(result.tenantName).toBe('Al Ahly Academy');
      expect(result.role).toBe(TenantRole.COACH);
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'TENANT_SWITCH',
        }),
      );
    });
  });

  describe('academy logo (owner request 2026-12-30)', () => {
    const context = {
      tenantId: 'tenant-1',
      actorUserId: 'user-1',
      role: TenantRole.OWNER,
    } as unknown as Parameters<TenancyService['updateLogo']>[0];
    const png = `data:image/png;base64,${Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]).toString('base64')}`;
    const academyLogo = { deleteMany: vi.fn(), create: vi.fn() };
    const tenantUpdate = vi.fn();

    beforeEach(() => {
      vi.clearAllMocks();
      academyLogo.create.mockResolvedValue({ id: 'logo-2' });
      Object.assign(mockPrisma, { academyLogo });
      Object.assign(mockPrisma.tenant, { update: tenantUpdate });
    });

    it('replaces the logo and points the academy at its new address', async () => {
      await expect(service.updateLogo(context, png)).resolves.toEqual({
        logoUrl: '/v1/academy-logos/logo-2',
      });
      expect(academyLogo.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
      expect(academyLogo.create.mock.calls[0]?.[0].data).toMatchObject({
        tenantId: 'tenant-1',
        contentType: 'image/png',
      });
      expect(tenantUpdate.mock.calls[0]?.[0]).toMatchObject({
        where: { id: 'tenant-1' },
        data: { logoUrl: '/v1/academy-logos/logo-2' },
      });
    });

    it('removes the logo', async () => {
      await expect(service.updateLogo(context, null)).resolves.toEqual({ logoUrl: null });
      expect(academyLogo.create).not.toHaveBeenCalled();
      expect(tenantUpdate.mock.calls[0]?.[0].data).toEqual({ logoUrl: null });
    });

    it('answers 404 for an unknown logo', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([]);
      await expect(service.getLogoImage('x')).rejects.toThrow('Logo not found');
    });
  });

  describe('inviteStaff', () => {
    it('throws ConflictException if invitee is already an active member', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue({
        id: 'mem-existing',
        status: 'ACTIVE',
      });

      await expect(
        service.inviteStaff(
          { tenantId: 'tenant-1', actorUserId: 'owner-1', locale: 'ar' },
          { email: 'existing@example.com', role: TenantRole.COACH },
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('throws ConflictException if an active invitation is already pending', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue(null);
      mockPrisma.invitation.findFirst.mockResolvedValue({
        id: 'inv-active-pending',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 100000),
      });

      await expect(
        service.inviteStaff(
          { tenantId: 'tenant-1', actorUserId: 'owner-1', locale: 'ar' },
          { email: 'pending@example.com', role: TenantRole.COACH },
        ),
      ).rejects.toThrow('An active invitation is already pending for this email address');
    });

    it('creates an invitation with secure hashed token and dispatches activation email', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue(null);
      mockPrisma.invitation.findFirst.mockResolvedValue(null);
      mockPrisma.invitation.create.mockResolvedValue({
        id: 'inv-1',
        email: 'newcoach@example.com',
        role: TenantRole.COACH,
        expiresAt: new Date(),
      });
      mockPrisma.tenant.findUnique.mockResolvedValue({ name: 'Stars Academy' });
      mockPrisma.user.findUnique.mockResolvedValue({ name: 'Captain Ahmed' });

      const result = await service.inviteStaff(
        { tenantId: 'tenant-1', actorUserId: 'owner-1', locale: 'ar' },
        { email: 'newcoach@example.com', role: TenantRole.COACH },
      );

      expect(result.email).toBe('newcoach@example.com');
      expect(result.token).toBe('invitation-token-32-chars-long');
      expect(result.emailDelivered).toBe(true);
      expect(result.deliveryStatus).toBe('SENT');
      expect(mockEmail.sendStaffInvite).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'newcoach@example.com',
          academyName: 'Stars Academy',
          role: TenantRole.COACH,
          invitedByName: 'Captain Ahmed',
        }),
      );
      expect(mockPrisma.invitation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            token: 'hashed-invitation-token',
          }),
        }),
      );
    });
  });

  describe('acceptInvitation identity binding', () => {
    const invitation = {
      id: 'inv-1',
      email: 'invited@example.com',
      tenantId: 'tenant-1',
      role: TenantRole.COACH,
      branchId: null,
      tenant: { name: 'Academy' },
    };

    it('rejects authenticated user with a different email', async () => {
      mockPrisma.$queryRaw.mockRejectedValue(new Error('INVITATION_EMAIL_MISMATCH'));
      await expect(
        service.acceptInvitation('attacker-id', { token: 'valid-token' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.tenantMembership.upsert).not.toHaveBeenCalled();
    });

    it('accepts only a verified matching account and records membership atomically', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        {
          invitation_id: 'inv-1',
          tenant_id: 'tenant-1',
          tenant_name: 'Academy',
          role: 'COACH',
          branch_id: null,
          membership_id: 'membership-1',
        },
      ]);

      const result = await service.acceptInvitation('verified-user', { token: 'valid-token' });

      expect(result.tenantId).toBe('tenant-1');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(mockPrisma.$queryRaw).toHaveBeenCalled();
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'MEMBERSHIP_ACCEPTED',
          resourceType: 'Invitation',
          resourceId: 'inv-1',
        }),
        expect.anything(),
      );
    });

    it('rejects a concurrently consumed invitation before activating membership', async () => {
      mockPrisma.$queryRaw.mockRejectedValue(new Error('INVALID_OR_EXPIRED_INVITATION'));

      await expect(
        service.acceptInvitation('verified-user', { token: 'valid-token' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.tenantMembership.upsert).not.toHaveBeenCalled();
    });

    it('rejects an unverified account even if the invitation email matches', async () => {
      mockPrisma.$queryRaw.mockRejectedValue(new Error('EMAIL_NOT_VERIFIED'));
      await expect(
        service.acceptInvitation('unverified-user', { token: 'valid-token' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.tenantMembership.upsert).not.toHaveBeenCalled();
    });

    it('fails closed and does not trigger legacy writes if redemption database function fails unexpectedly', async () => {
      mockPrisma.$queryRaw.mockRejectedValue(new Error('UNEXPECTED_DATABASE_FAILURE'));
      await expect(
        service.acceptInvitation('verified-user', { token: 'valid-token' }),
      ).rejects.toThrow('UNEXPECTED_DATABASE_FAILURE');
      expect(mockPrisma.tenantMembership.upsert).not.toHaveBeenCalled();
    });

    it('rejects anonymous claims before creating a new account', async () => {
      mockPrisma.invitation.findFirst.mockResolvedValue(invitation);
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.acceptInvitation(undefined, { token: 'valid-token', password: 'new-password' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
      expect(mockPrisma.tenantMembership.upsert).not.toHaveBeenCalled();
    });

    it('rejects anonymous acceptance for an existing account', async () => {
      mockPrisma.invitation.findFirst.mockResolvedValue(invitation);
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing-user' });
      await expect(
        service.acceptInvitation(undefined, { token: 'valid-token', password: 'new-password' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
      expect(mockPrisma.tenantMembership.upsert).not.toHaveBeenCalled();
    });
  });

  describe('revokeMembership', () => {
    it('forbids revoking an OWNER membership', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue({
        id: 'mem-owner',
        tenantId: 'tenant-1',
        role: TenantRole.OWNER,
      });

      await expect(
        service.revokeMembership(
          { tenantId: 'tenant-1', actorUserId: 'owner-1', locale: 'ar' },
          'mem-owner',
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('revokes membership and invalidates all active sessions for the user', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue({
        id: 'mem-coach',
        tenantId: 'tenant-1',
        userId: 'coach-1',
        role: TenantRole.COACH,
      });

      const res = await service.revokeMembership(
        { tenantId: 'tenant-1', actorUserId: 'owner-1', locale: 'ar' },
        'mem-coach',
      );

      expect(res.message).toContain('revoked');
      expect(mockPrisma.tenantMembership.update).toHaveBeenCalledWith({
        where: { id: 'mem-coach' },
        data: { status: 'REVOKED' },
      });
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'coach-1', isRevoked: false },
        data: { isRevoked: true },
      });
      expect(mockToken.revokeAllUserTokens).not.toHaveBeenCalled();
    });
  });

  describe('coaches work in one branch (owner decision 2026-11-29)', () => {
    const ctx = {
      tenantId: '00000000-0000-4000-8000-0000000000a1',
      actorUserId: '00000000-0000-4000-8000-000000000001',
      role: 'OWNER',
      permissions: [],
      locale: 'ar',
    } as never;
    const BRANCH = '00000000-0000-4000-8000-0000000000b1';
    const staff = {
      name: 'New Coach',
      email: 'coach@example.test',
      password: 'Temp#Pass123',
      role: 'COACH' as const,
    };

    it('refuses a coach without a branch before creating any account', async () => {
      await expect(service.createStaffAccount(ctx, staff)).rejects.toMatchObject({
        status: 400,
        response: { code: 'VALIDATION_FAILED', message: 'Choose the branch this coach works in' },
      });
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('refuses a branch of another academy', async () => {
      mockPrisma.branch.findFirst.mockResolvedValue(null);
      await expect(
        service.createStaffAccount(ctx, { ...staff, branchId: BRANCH }),
      ).rejects.toMatchObject({ status: 400 });
      expect(mockPrisma.branch.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: BRANCH, tenantId: '00000000-0000-4000-8000-0000000000a1', status: 'ACTIVE' },
        }),
      );
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('an admin needs no branch (they work in every branch)', async () => {
      mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('stop after the branch check'));
      await expect(service.createStaffAccount(ctx, { ...staff, role: 'MANAGER' })).rejects.toThrow(
        'stop after the branch check',
      );
      expect(mockPrisma.branch.findFirst).not.toHaveBeenCalled();
    });

    it("sets an existing coach's branch and records it", async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue({
        id: 'm-1',
        role: 'COACH',
        branchId: null,
      });
      mockPrisma.branch.findFirst.mockResolvedValue({ id: BRANCH });
      mockPrisma.tenantMembership.update.mockResolvedValue({ id: 'm-1', branchId: BRANCH });

      await service.updateMembershipBranch(ctx, 'm-1', { branchId: BRANCH });

      expect(mockPrisma.tenantMembership.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'm-1' }, data: { branchId: BRANCH } }),
      );
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'STAFF_BRANCH_CHANGED' }),
        expect.anything(),
      );
    });

    it('an owner or admin is not given a branch', async () => {
      mockPrisma.tenantMembership.findFirst.mockResolvedValue({
        id: 'm-2',
        role: 'MANAGER',
        branchId: null,
      });
      await expect(
        service.updateMembershipBranch(ctx, 'm-2', { branchId: BRANCH }),
      ).rejects.toMatchObject({ status: 400 });
      expect(mockPrisma.tenantMembership.update).not.toHaveBeenCalled();
    });
  });
});
