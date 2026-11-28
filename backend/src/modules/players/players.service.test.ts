import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PlayersService } from './players.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { Permission, type TenantContext } from '@academy/shared';

type MockFn = ReturnType<typeof vi.fn>;

interface MockPrisma {
  player: {
    findMany: MockFn;
    findUnique: MockFn;
    findFirst: MockFn;
    count: MockFn;
    create: MockFn;
    update: MockFn;
  };
  guardian: {
    create: MockFn;
  };
  playerEnrollment: {
    create: MockFn;
    count: MockFn;
    updateMany: MockFn;
  };
  groupMember: {
    create: MockFn;
    findFirst: MockFn;
    updateMany: MockFn;
  };
  branch: {
    findUnique: MockFn;
  };
  withTenantTransaction: MockFn;
}

interface MockAudit {
  logEvent: MockFn;
}

describe('PlayersService', () => {
  let service: PlayersService;
  let mockPrisma: MockPrisma;
  let mockAudit: MockAudit;

  const mockTenantContext: TenantContext = {
    tenantId: '00000000-0000-4000-8000-000000000001',
    actorUserId: '00000000-0000-4000-8000-000000000099',
    locale: 'ar',
    permissions: [Permission.PLAYERS_SENSITIVE_READ],
  };

  beforeEach(() => {
    mockPrisma = {
      player: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      guardian: {
        create: vi.fn(),
      },
      playerEnrollment: {
        create: vi.fn(),
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      groupMember: {
        create: vi.fn(),
        findFirst: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      branch: {
        findUnique: vi.fn(),
      },
      withTenantTransaction: vi.fn().mockImplementation((_opts, fn) => fn(mockPrisma)),
    };

    mockAudit = {
      logEvent: vi.fn().mockResolvedValue(undefined),
    };

    service = new PlayersService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      { createNotification: vi.fn() } as unknown as NotificationsService,
    );
  });

  describe('createPlayer', () => {
    it('creates player, primary guardian, and active enrollment atomically inside tenant transaction', async () => {
      mockPrisma.branch.findUnique.mockResolvedValue({
        id: 'branch-1',
        name: 'الفرع الرئيسي',
        code: 'MAIN',
        status: 'ACTIVE',
        capacity: 100,
      });
      mockPrisma.player.findFirst.mockResolvedValue(null);

      mockPrisma.player.create.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        gender: 'MALE',
        dateOfBirth: new Date('2014-05-10T00:00:00Z'),
        nationalId: '12345678901234',
        photoUrl: null,
        emergencyContactName: 'Natsuko Ozora',
        emergencyContactPhone: '+201000000001',
        medicalNotes: null,
        status: 'ACTIVE',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });

      mockPrisma.guardian.create.mockResolvedValue({
        id: 'guardian-1',
        tenantId: mockTenantContext.tenantId,
        playerId: 'player-1',
        firstName: 'Natsuko',
        lastName: 'Ozora',
        relationship: 'MOTHER',
        phone: '+201000000001',
        email: 'mother@example.com',
        isPrimary: true,
      });

      mockPrisma.playerEnrollment.create.mockResolvedValue({
        id: 'enrollment-1',
        tenantId: mockTenantContext.tenantId,
        playerId: 'player-1',
        branchId: 'branch-1',
        sport: 'FOOTBALL',
        status: 'ACTIVE',
        startDate: new Date('2026-01-01T00:00:00Z'),
        notes: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        branch: {
          id: 'branch-1',
          name: 'الفرع الرئيسي',
          code: 'MAIN',
        },
      });

      const res = await service.createPlayer(mockTenantContext, {
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        gender: 'MALE',
        dateOfBirth: '2014-05-10',
        nationalId: '12345678901234',
        emergencyContactName: 'Natsuko Ozora',
        emergencyContactPhone: '+201000000001',
        primaryGuardian: {
          firstName: 'Natsuko',
          lastName: 'Ozora',
          relationship: 'MOTHER',
          phone: '+201000000001',
          email: 'mother@example.com',
          isPrimary: true,
        },
        initialBranchId: 'branch-1',
        sport: 'FOOTBALL',
      });

      expect(res.firstName).toBe('Tsubasa');
      expect(res.guardians).toHaveLength(1);
      expect(res.enrollments).toHaveLength(1);
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLAYER_REGISTER',
          resourceType: 'Player',
          resourceId: 'player-1',
        }),
        expect.anything(),
      );
    });

    it('creates sign-in accounts for the player and guardian, then e-mails them after commit (2026-11-28)', async () => {
      mockPrisma.branch.findUnique.mockResolvedValue({
        id: 'branch-1',
        name: 'Main',
        code: 'MAIN',
        status: 'ACTIVE',
        capacity: null,
      });
      mockPrisma.player.findFirst.mockResolvedValue(null);
      mockPrisma.player.create.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        firstName: 'Pa',
        lastName: 'Player',
        gender: 'MALE',
        dateOfBirth: new Date('2012-01-01T00:00:00Z'),
        nationalId: null,
        photoUrl: null,
        emergencyContactName: 'Pa Guardian',
        emergencyContactPhone: '01000000001',
        medicalNotes: null,
        status: 'ACTIVE',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });
      mockPrisma.guardian.create.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'guardian-1',
          ...data,
        }),
      );
      mockPrisma.playerEnrollment.create.mockResolvedValue({
        id: 'enrollment-1',
        branchId: 'branch-1',
        sport: 'FOOTBALL',
        status: 'ACTIVE',
        startDate: new Date('2026-01-01T00:00:00Z'),
        notes: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        branch: { id: 'branch-1', name: 'Main', code: 'MAIN' },
      });
      const queryRaw = vi.fn().mockResolvedValue([{ id: 'new-user' }]);
      const tenantFind = vi.fn().mockResolvedValue({ name: 'Stars' });
      Object.assign(mockPrisma, { $queryRaw: queryRaw, tenant: { findUnique: tenantFind } });
      const email = {
        sendAccountCreated: vi.fn().mockResolvedValue({ delivered: true, status: 'SENT' }),
        sendPlayerEnrollmentWelcome: vi.fn().mockResolvedValue({ delivered: true }),
      };
      const hash = vi.fn(async (p: string) => `$argon2id$hash-of-${p.length}`);
      const withAccounts = new PlayersService(
        mockPrisma as unknown as PrismaService,
        mockAudit as unknown as AuditService,
        { createNotification: vi.fn() } as unknown as NotificationsService,
        email as never,
        { hash } as never,
      );

      await withAccounts.createPlayer(mockTenantContext, {
        firstName: 'Pa',
        lastName: 'Player',
        gender: 'MALE',
        dateOfBirth: '2012-01-01',
        emergencyContactName: 'Pa Guardian',
        emergencyContactPhone: '01000000001',
        primaryGuardian: {
          firstName: 'Pa',
          lastName: 'Guardian',
          relationship: 'FATHER',
          phone: '01000000001',
          isPrimary: true,
        },
        initialBranchId: 'branch-1',
        sport: 'FOOTBALL',
        playerAccount: { email: 'Kid@Example.com', password: 'Player#Pass123' },
        guardianAccount: { email: 'dad@example.com', password: 'Guard#Pass1234' },
      });

      // Hashes, never passwords, go to tenant_provision_account; the player link first, then the guardian link.
      expect(queryRaw).toHaveBeenCalledTimes(2);
      const [playerCall, guardianCall] = queryRaw.mock.calls as unknown[][];
      expect(playerCall?.slice(1)).toEqual([
        'kid@example.com',
        'Pa Player',
        null,
        '$argon2id$hash-of-14',
        'player-1',
        null,
      ]);
      expect(guardianCall?.slice(1)).toEqual([
        'dad@example.com',
        'Pa Guardian',
        '01000000001',
        '$argon2id$hash-of-14',
        null,
        'guardian-1',
      ]);
      expect(JSON.stringify(queryRaw.mock.calls)).not.toContain('Player#Pass123');
      // The guardian record keeps the account address as its contact e-mail.
      expect(mockPrisma.guardian.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ email: 'dad@example.com' }) }),
      );
      expect(email.sendAccountCreated).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'Kid@Example.com',
          role: 'PLAYER',
          password: 'Player#Pass123',
          academyName: 'Stars',
        }),
      );
      expect(email.sendAccountCreated).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'dad@example.com', role: 'GUARDIAN', name: 'Pa Guardian' }),
      );
    });

    it('refuses the same e-mail for the player and the guardian before writing anything', async () => {
      await expect(
        service.createPlayer(mockTenantContext, {
          firstName: 'Pa',
          lastName: 'Player',
          gender: 'MALE',
          emergencyContactName: 'Pa Guardian',
          emergencyContactPhone: '01000000001',
          primaryGuardian: {
            firstName: 'Pa',
            lastName: 'Guardian',
            relationship: 'FATHER',
            phone: '01000000001',
            isPrimary: true,
          },
          initialBranchId: 'branch-1',
          sport: 'FOOTBALL',
          playerAccount: { email: 'same@example.com', password: 'Player#Pass123' },
          guardianAccount: { email: 'SAME@example.com', password: 'Guard#Pass1234' },
        }),
      ).rejects.toThrow('different e-mail addresses');
      expect(mockPrisma.withTenantTransaction).not.toHaveBeenCalled();
    });

    it('rejects player creation if branch is at capacity', async () => {
      mockPrisma.branch.findUnique.mockResolvedValue({
        id: 'branch-1',
        status: 'ACTIVE',
        capacity: 10,
      });
      mockPrisma.playerEnrollment.count.mockResolvedValue(10);

      await expect(
        service.createPlayer(mockTenantContext, {
          firstName: 'Cap',
          lastName: 'Full',
          gender: 'MALE',
          dateOfBirth: '2014-05-10',
          emergencyContactName: 'Contact',
          emergencyContactPhone: '+201000000000',
          primaryGuardian: {
            firstName: 'G',
            lastName: 'L',
            relationship: 'FATHER',
            phone: '+201000000000',
            isPrimary: true,
          },
          initialBranchId: 'branch-1',
          sport: 'FOOTBALL',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects player creation if nationalId is already registered in tenant', async () => {
      mockPrisma.branch.findUnique.mockResolvedValue({
        id: 'branch-1',
        status: 'ACTIVE',
      });
      mockPrisma.player.findFirst.mockResolvedValue({ id: 'existing-player' });

      await expect(
        service.createPlayer(mockTenantContext, {
          firstName: 'Duplicate',
          lastName: 'Player',
          gender: 'MALE',
          dateOfBirth: '2014-05-10',
          nationalId: '12345678901234',
          emergencyContactName: 'Contact',
          emergencyContactPhone: '+201000000000',
          primaryGuardian: {
            firstName: 'G',
            lastName: 'L',
            relationship: 'FATHER',
            phone: '+201000000000',
            isPrimary: true,
          },
          initialBranchId: 'branch-1',
          sport: 'FOOTBALL',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects player creation in another branch if actor is branch-scoped', async () => {
      const branchScopedContext: TenantContext = {
        ...mockTenantContext,
        branchId: 'my-branch-id',
      };

      await expect(
        service.createPlayer(branchScopedContext, {
          firstName: 'Tsubasa',
          lastName: 'Ozora',
          gender: 'MALE',
          dateOfBirth: '2014-05-10',
          emergencyContactName: 'Contact',
          emergencyContactPhone: '+201000000000',
          primaryGuardian: {
            firstName: 'G',
            lastName: 'L',
            relationship: 'FATHER',
            phone: '+201000000000',
            isPrimary: true,
          },
          initialBranchId: 'different-branch-id',
          sport: 'FOOTBALL',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('listPlayers', () => {
    it('returns paginated players with primary guardian and active enrollment', async () => {
      mockPrisma.player.count.mockResolvedValue(1);
      mockPrisma.player.findMany.mockResolvedValue([
        {
          id: 'player-1',
          tenantId: mockTenantContext.tenantId,
          firstName: 'Tsubasa',
          lastName: 'Ozora',
          gender: 'MALE',
          dateOfBirth: new Date('2014-05-10T00:00:00Z'),
          nationalId: null,
          photoUrl: null,
          emergencyContactName: 'Contact',
          emergencyContactPhone: '+201000000000',
          status: 'ACTIVE',
          guardians: [
            {
              id: 'g1',
              firstName: 'Natsuko',
              lastName: 'Ozora',
              relationship: 'MOTHER',
              phone: '+201000000001',
              email: null,
              isPrimary: true,
            },
          ],
          enrollments: [
            {
              id: 'e1',
              branch: {
                id: 'b1',
                name: 'الفرع الرئيسي',
                code: 'MAIN',
              },
            },
          ],
          createdAt: new Date('2026-01-01T00:00:00Z'),
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]);

      const res = await service.listPlayers(mockTenantContext, { page: 1, limit: 10 });
      expect(res.total).toBe(1);
      expect(res.items).toHaveLength(1);
      expect(res.items[0]?.primaryGuardian?.firstName).toBe('Natsuko');
      expect(res.items[0]?.currentBranch?.name).toBe('الفرع الرئيسي');
    });
  });

  describe('getPlayerById', () => {
    it('throws NotFoundException if player does not exist', async () => {
      mockPrisma.player.findUnique.mockResolvedValue(null);

      await expect(service.getPlayerById(mockTenantContext, 'missing-id')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('minimizes sensitive data (nationalId, medicalNotes) when user lacks PLAYERS_SENSITIVE_READ', async () => {
      const restrictedContext: TenantContext = {
        tenantId: mockTenantContext.tenantId,
        actorUserId: 'coach-user-id',
        locale: mockTenantContext.locale,
        permissions: [],
      };

      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        gender: 'MALE',
        dateOfBirth: new Date('2014-05-10T00:00:00Z'),
        nationalId: '29901011234567',
        medicalNotes: 'Asthma inhaler required',
        emergencyContactName: 'Natsuko',
        emergencyContactPhone: '+201000000000',
        status: 'ACTIVE',
        guardians: [],
        enrollments: [],
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });

      const player = await service.getPlayerById(restrictedContext, 'player-1');
      expect(player.nationalId).toBeNull();
      expect(player.medicalNotes).toBeNull();
      expect(player.firstName).toBe('Tsubasa');
    });

    it('returns sensitive data when user has PLAYERS_SENSITIVE_READ', async () => {
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        gender: 'MALE',
        dateOfBirth: new Date('2014-05-10T00:00:00Z'),
        nationalId: '29901011234567',
        medicalNotes: 'Asthma inhaler required',
        emergencyContactName: 'Natsuko',
        emergencyContactPhone: '+201000000000',
        status: 'ACTIVE',
        guardians: [],
        enrollments: [],
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });

      const player = await service.getPlayerById(mockTenantContext, 'player-1');
      expect(player.nationalId).toBe('29901011234567');
      expect(player.medicalNotes).toBe('Asthma inhaler required');
    });

    it('rejects branch-scoped user access if player only had a historical/transferred enrollment in their branch', async () => {
      const branchScopedContext: TenantContext = {
        tenantId: mockTenantContext.tenantId,
        actorUserId: 'staff-branch-1',
        branchId: 'branch-1',
        locale: mockTenantContext.locale,
        permissions: [],
      };

      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        status: 'ACTIVE',
        guardians: [],
        enrollments: [
          {
            id: 'old-enr',
            branchId: 'branch-1',
            status: 'TRANSFERRED', // Historical, not active
            branch: { id: 'branch-1', name: 'Branch 1', code: 'B1' },
          },
          {
            id: 'current-enr',
            branchId: 'branch-2',
            status: 'ACTIVE',
            branch: { id: 'branch-2', name: 'Branch 2', code: 'B2' },
          },
        ],
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });

      await expect(service.getPlayerById(branchScopedContext, 'player-1')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('updatePlayer', () => {
    it('rejects modifying medicalNotes when actor lacks PLAYERS_SENSITIVE_READ', async () => {
      const restrictedContext: TenantContext = {
        tenantId: mockTenantContext.tenantId,
        actorUserId: 'staff-user',
        locale: mockTenantContext.locale,
        permissions: [],
      };

      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        medicalNotes: 'Original notes',
        enrollments: [],
      });

      await expect(
        service.updatePlayer(restrictedContext, 'player-1', {
          medicalNotes: 'Altered notes',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects update if nationalId belongs to another player in tenant', async () => {
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        nationalId: '11111111111111',
        enrollments: [],
      });

      mockPrisma.player.findFirst.mockResolvedValue({
        id: 'player-2-other',
      });

      await expect(
        service.updatePlayer(mockTenantContext, 'player-1', {
          nationalId: '22222222222222',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('2026-11-25: edits the shared form fields; the guardian is also the emergency contact', async () => {
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        nationalId: null,
        enrollments: [],
      });
      const guardian = {
        findFirst: vi.fn().mockResolvedValue({ id: 'g-1' }),
        update: vi.fn().mockResolvedValue({}),
        create: vi.fn(),
      };
      (mockPrisma as unknown as { guardian: typeof guardian }).guardian = guardian;
      mockPrisma.player.update.mockResolvedValue({
        id: 'player-1',
        tenantId: mockTenantContext.tenantId,
        firstName: 'Omar',
        lastName: 'Ali',
        gender: 'MALE',
        dateOfBirth: new Date('2013-01-01'),
        jerseyNumber: 9,
        emergencyContactName: 'Ali Hassan Omar',
        emergencyContactPhone: '01000000002',
        status: 'ACTIVE',
        guardians: [],
        enrollments: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.updatePlayer(mockTenantContext, 'player-1', {
        birthYear: 2013,
        jerseyNumber: 9,
        guardianName: 'Ali Hassan Omar',
        guardianPhone: '01000000002',
      });

      expect(mockPrisma.player.update.mock.calls[0]?.[0].data).toMatchObject({
        dateOfBirth: new Date('2013-01-01'),
        jerseyNumber: 9,
        emergencyContactName: 'Ali Hassan Omar',
        emergencyContactPhone: '01000000002',
      });
      expect(guardian.update.mock.calls[0]?.[0].data).toEqual({
        firstName: 'Ali',
        lastName: 'Hassan Omar',
        phone: '01000000002',
      });
      expect(result.jerseyNumber).toBe(9);
    });
  });

  describe('Player QR Card Management', () => {
    const mockPlayer = {
      id: '00000000-0000-4000-8000-000000000101',
      tenantId: mockTenantContext.tenantId,
      firstName: 'كريم',
      lastName: 'محمود',
      membershipNumber: 'ACAD-2026-000101',
      photoUrl: null,
      qrCardCode: 'abc123def456',
      qrCardIssuedAt: new Date('2026-10-20T10:00:00Z'),
      qrCardRevokedAt: null,
      tenant: { id: mockTenantContext.tenantId, name: 'أكاديمية الفرسان', slug: 'forsan' },
      enrollments: [{ branchId: 'branch-1', status: 'ACTIVE' }],
    };

    it('returns existing QR card if already issued', async () => {
      mockPrisma.player.findUnique.mockResolvedValue(mockPlayer);

      const card = await service.getPlayerQrCard(mockTenantContext, mockPlayer.id);

      expect(card.playerId).toBe(mockPlayer.id);
      expect(card.qrCardCode).toBe('abc123def456');
      expect(card.isRevoked).toBe(false);
      expect(card.revokedAt).toBeNull();
      expect(card.membershipNumber).toBe('ACAD-2026-000101');
    });

    it('issues default QR card if qrCardCode is null', async () => {
      const playerWithoutCard = {
        ...mockPlayer,
        qrCardCode: null,
        qrCardIssuedAt: null,
        membershipNumber: null,
      };
      mockPrisma.player.findUnique.mockResolvedValue(playerWithoutCard);
      mockPrisma.player.update.mockResolvedValue({
        ...playerWithoutCard,
        membershipNumber: 'FORS-2026-000101',
        qrCardCode: 'newlygeneratedcode123',
        qrCardIssuedAt: new Date(),
        qrCardRevokedAt: null,
      });

      const card = await service.getPlayerQrCard(mockTenantContext, mockPlayer.id);

      expect(card.qrCardCode).toBe('newlygeneratedcode123');
      expect(card.isRevoked).toBe(false);
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLAYER_QR_CARD_ISSUED',
          resourceId: mockPlayer.id,
        }),
        expect.anything(),
      );
    });

    it('rotates player QR card code and logs audit event', async () => {
      mockPrisma.player.findUnique.mockResolvedValue(mockPlayer);
      mockPrisma.player.update.mockResolvedValue({
        ...mockPlayer,
        qrCardCode: 'rotatedcode987654321',
        qrCardIssuedAt: new Date(),
        qrCardRevokedAt: null,
      });

      const card = await service.rotatePlayerQrCard(mockTenantContext, mockPlayer.id, {
        reason: 'Lost physical badge',
      });

      expect(card.qrCardCode).toBe('rotatedcode987654321');
      expect(card.isRevoked).toBe(false);
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLAYER_QR_CARD_ROTATED',
          resourceId: mockPlayer.id,
          metadata: expect.objectContaining({
            reason: 'Lost physical badge',
          }),
        }),
        expect.anything(),
      );
    });

    it('revokes player QR card and marks isRevoked true', async () => {
      mockPrisma.player.findUnique.mockResolvedValue(mockPlayer);
      const revokedAt = new Date();
      mockPrisma.player.update.mockResolvedValue({
        ...mockPlayer,
        qrCardRevokedAt: revokedAt,
      });

      const card = await service.revokePlayerQrCard(mockTenantContext, mockPlayer.id, {
        reason: 'Membership suspended due to non-payment',
      });

      expect(card.isRevoked).toBe(true);
      expect(card.revokedAt).toBeTruthy();
      expect(new Date(card.revokedAt!).getTime()).not.toBeNaN();
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLAYER_QR_CARD_REVOKED',
          resourceId: mockPlayer.id,
        }),
        expect.anything(),
      );
    });

    it('enforces branch isolation on QR card operations', async () => {
      const branchScopedContext: TenantContext = {
        ...mockTenantContext,
        branchId: 'other-branch-99',
      };
      mockPrisma.player.findUnique.mockResolvedValue(mockPlayer);

      await expect(service.getPlayerQrCard(branchScopedContext, mockPlayer.id)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('getPlayerDeletionImpact and safeDeletePlayer', () => {
    it('generates pre-deletion impact assessment report', async () => {
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        enrollments: [{ id: 'enr-1', status: 'ACTIVE' }],
        groupMemberships: [{ id: 'gm-1', status: 'ACTIVE' }],
        _count: {
          attendanceEvents: 14,
          evaluations: 3,
          subscriptions: 2,
          financialTransactions: 2,
        },
      });

      const impact = await service.getPlayerDeletionImpact(mockTenantContext, 'player-1');

      expect(impact.playerId).toBe('player-1');
      expect(impact.playerName).toBe('Tsubasa Ozora');
      expect(impact.activeEnrollments).toBe(1);
      expect(impact.activeGroupMemberships).toBe(1);
      expect(impact.attendanceRecordsCount).toBe(14);
      expect(impact.financialTransactionsCount).toBe(2);
      expect(impact.canSafelyArchive).toBe(true);
      expect(impact.warnings.length).toBeGreaterThan(0);
    });

    it('safely soft-deletes player, cancels active enrollments, and logs audit', async () => {
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        enrollments: [{ id: 'enr-1', branchId: 'branch-1', status: 'ACTIVE' }],
        groupMemberships: [{ id: 'gm-1', status: 'ACTIVE' }],
        qrCardRevokedAt: null,
      });

      mockPrisma.player.update.mockResolvedValue({ id: 'player-1', status: 'INACTIVE' });

      const res = await service.safeDeletePlayer(mockTenantContext, 'player-1');

      expect(res.success).toBe(true);
      expect(res.playerId).toBe('player-1');
      expect(mockPrisma.player.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'player-1' },
          data: expect.objectContaining({
            status: 'INACTIVE',
          }),
        }),
      );
      expect(mockPrisma.playerEnrollment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId: mockTenantContext.tenantId,
            playerId: 'player-1',
            status: 'ACTIVE',
          },
          data: expect.objectContaining({
            status: 'CANCELLED',
          }),
        }),
      );
      expect(mockAudit.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLAYER_SOFT_DELETED',
          resourceId: 'player-1',
        }),
        expect.anything(),
      );
    });
  });
});
