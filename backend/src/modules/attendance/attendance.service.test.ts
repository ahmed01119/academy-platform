import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { AttendanceService } from './attendance.service';
import { AttendanceRosterService } from './attendance-roster.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { TenantContext } from '@academy/shared';

type MockFn = ReturnType<typeof vi.fn>;

/**
 * The tests run at 10:30 Cairo time on 2026-10-22 (07:30 UTC), inside the attendance window of the 10:00–11:30 session
 * used by the fixtures (owner decision 2026-11-28: attendance opens 15 minutes before the start, closes at the end).
 */
const NOW = new Date('2026-10-22T07:30:00Z');
const OPEN_SESSION_TIMES = {
  sessionDate: new Date('2026-10-22T00:00:00Z'),
  startTime: '10:00',
  endTime: '11:30',
};

interface MockPrisma {
  withTenantTransaction: MockFn;
  $executeRaw: MockFn;
  branch: {
    findUnique: MockFn;
  };
  trainingGroup: {
    findUnique: MockFn;
  };
  attendanceSession: {
    create: MockFn;
    findUnique: MockFn;
    findMany: MockFn;
    update: MockFn;
    count: MockFn;
  };
  attendanceRecord: {
    groupBy: MockFn;
    findUnique: MockFn;
    create: MockFn;
    createMany: MockFn;
    update: MockFn;
  };
  attendanceCorrection: {
    create: MockFn;
  };
  attendanceEvent: {
    create: MockFn;
    findMany: MockFn;
  };
  attendanceIdempotency: {
    findUnique: MockFn;
    create: MockFn;
  };
  player: {
    findUnique: MockFn;
    findFirst: MockFn;
    findMany: MockFn;
  };
  playerEnrollment: {
    findFirst: MockFn;
  };
  playerSubscription: {
    findMany: MockFn;
    findFirst: MockFn;
  };
  tenant: {
    findUnique: MockFn;
  };
  user: {
    findMany: MockFn;
  };
  groupCoach: {
    findFirst: MockFn;
  };
}

describe('AttendanceService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  let service: AttendanceService;
  let mockPrisma: MockPrisma;
  let mockAudit: { logEvent: MockFn };

  const tenantContext: TenantContext = {
    tenantId: '00000000-0000-4000-8000-000000000201',
    branchId: '00000000-0000-4000-8000-000000000211',
    actorUserId: '00000000-0000-4000-8000-000000000241',
    locale: 'en',
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    mockPrisma = {
      withTenantTransaction: vi.fn(async (_opts, fn) => fn(mockPrisma)),
      $executeRaw: vi.fn().mockResolvedValue(0),
      branch: {
        findUnique: vi.fn(),
      },
      trainingGroup: {
        findUnique: vi.fn(),
      },
      attendanceSession: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        count: vi.fn(),
      },
      attendanceRecord: {
        groupBy: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        createMany: vi.fn(),
        update: vi.fn(),
      },
      attendanceCorrection: {
        create: vi.fn(),
      },
      attendanceEvent: {
        create: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([]),
      },
      attendanceIdempotency: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      player: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      playerSubscription: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      playerEnrollment: {
        findFirst: vi.fn().mockResolvedValue({ id: 'enr-1', status: 'ACTIVE' }),
      },
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: tenantContext.tenantId,
          timezone: 'Africa/Cairo',
          latenessGraceMinutes: 15,
        }),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      groupCoach: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };

    mockAudit = {
      logEvent: vi.fn().mockResolvedValue(undefined),
    };

    service = new AttendanceService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
      new AttendanceRosterService(mockPrisma as unknown as PrismaService),
    );
  });

  describe('createSession', () => {
    it('creates attendance session and populates roster from active group members', async () => {
      mockPrisma.branch.findUnique.mockResolvedValue({
        id: tenantContext.branchId,
        status: 'ACTIVE',
      });
      mockPrisma.trainingGroup.findUnique.mockResolvedValue({
        id: 'group-1',
        branchId: tenantContext.branchId,
        status: 'ACTIVE',
        members: [{ playerId: 'p1' }, { playerId: 'p2' }],
      });
      mockPrisma.attendanceSession.create.mockResolvedValue({
        id: 'session-1',
        groupName: 'U14 Boys',
      });

      const result = await service.createSession(tenantContext, {
        branchId: tenantContext.branchId!,
        groupId: 'group-1',
        sport: 'FOOTBALL',
        groupName: 'U14 Boys',
        sessionDate: '2026-10-20',
        startTime: '16:00',
        endTime: '17:30',
      });

      expect(result.id).toBe('session-1');
      expect(mockPrisma.attendanceSession.create).toHaveBeenCalled();
      expect(mockPrisma.attendanceRecord.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.arrayContaining([
            expect.objectContaining({ playerId: 'p1', status: 'UNMARKED' }),
            expect.objectContaining({ playerId: 'p2', status: 'UNMARKED' }),
          ]),
        }),
      );
    });

    it('rejects creating session in unauthorized branch', async () => {
      await expect(
        service.createSession(tenantContext, {
          branchId: '00000000-0000-4000-8000-000000000299',
          sport: 'FOOTBALL',
          groupName: 'U14 Boys',
          sessionDate: '2026-10-20',
          startTime: '16:00',
          endTime: '17:30',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('recordAttendance', () => {
    const request = {
      sessionId: 'session-1',
      playerId: 'player-1',
      status: 'PRESENT' as const,
      idempotencyKey: '00000000-0000-4000-8000-000000000401',
    };

    it('records player attendance, writes append-only event, and stores idempotency', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
      });
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'player-1',
        status: 'UNMARKED',
        version: 1,
      });
      mockPrisma.attendanceRecord.update.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'player-1',
        status: 'PRESENT',
        version: 2,
      });

      const res = await service.recordAttendance(tenantContext, request);
      expect(res.record.status).toBe('PRESENT');
      expect(mockPrisma.attendanceEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            newStatus: 'PRESENT',
            source: 'MANUAL',
          }),
        }),
      );
      expect(mockPrisma.attendanceIdempotency.create).toHaveBeenCalled();
    });

    it('returns existing cached response on idempotent retry', async () => {
      mockPrisma.attendanceIdempotency.findUnique.mockResolvedValue({
        response: { record: { id: 'rec-1', status: 'PRESENT' } },
      });

      const res = await service.recordAttendance(tenantContext, request);
      expect(res).toEqual({ record: { id: 'rec-1', status: 'PRESENT' } });
      expect(mockPrisma.attendanceRecord.update).not.toHaveBeenCalled();
    });

    it('rejects recording on closed session', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'CLOSED',
      });

      await expect(service.recordAttendance(tenantContext, request)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects on version conflict', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
      });
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'player-1',
        status: 'UNMARKED',
        version: 5,
      });

      await expect(
        service.recordAttendance(tenantContext, {
          ...request,
          expectedVersion: 1,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects recording attendance if player is not actively enrolled in the session branch', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
      });
      mockPrisma.playerEnrollment.findFirst.mockResolvedValue(null);

      await expect(service.recordAttendance(tenantContext, request)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('bulkRecordAttendance', () => {
    it('marks attendance for multiple records atomically with append-only events', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
      });
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'p1',
        status: 'UNMARKED',
        version: 1,
      });
      mockPrisma.attendanceRecord.update.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'p1',
        status: 'PRESENT',
        version: 2,
      });

      const res = await service.bulkRecordAttendance(tenantContext, {
        sessionId: 'session-1',
        idempotencyKey: 'idemp-bulk-1',
        records: [{ playerId: 'p1', status: 'PRESENT' }],
      });

      expect(res.count).toBe(1);
      expect(mockPrisma.attendanceEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            source: 'BULK_MARK',
          }),
        }),
      );
    });

    it('rejects bulk recording if a player is not actively enrolled in the session branch', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
      });
      mockPrisma.playerEnrollment.findFirst.mockResolvedValue(null);

      await expect(
        service.bulkRecordAttendance(tenantContext, {
          sessionId: 'session-1',
          idempotencyKey: 'idemp-bulk-err',
          records: [{ playerId: 'p-transferred', status: 'PRESENT' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('temporary QR check-in', () => {
    it('generates a secure temporary token with expiry', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
      });
      mockPrisma.attendanceSession.update.mockResolvedValue({});

      const res = await service.generateQrCode(tenantContext, 'session-1', {
        expiresInSeconds: 60,
      });
      expect(res.token).toBeDefined();
      expect(res.qrPayload).toContain('ACADEMY_CHECKIN');
      expect(res.expiresAt).toBeDefined();
    });

    it('checks in player with valid QR token and writes QR_CHECKIN event', async () => {
      const futureDate = new Date(Date.now() + 60000);
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
        qrCodeSecret: 'valid-secret-token',
        qrCodeExpiresAt: futureDate,
      });
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        firstName: 'Tsubasa',
        lastName: 'Ozora',
        status: 'ACTIVE',
      });
      mockPrisma.playerEnrollment.findFirst.mockResolvedValue({
        id: 'enr-1',
        status: 'ACTIVE',
      });
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'player-1',
        status: 'UNMARKED',
        version: 1,
      });
      mockPrisma.attendanceRecord.update.mockResolvedValue({
        id: 'rec-1',
        status: 'PRESENT',
      });

      const res = await service.checkInViaQr(tenantContext, 'session-1', {
        token: 'valid-secret-token',
        playerId: 'player-1',
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.attendanceEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            source: 'QR_CHECKIN',
          }),
        }),
      );
    });

    it('rejects QR check-in if player is not actively enrolled in the session branch', async () => {
      const futureDate = new Date(Date.now() + 60000);
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
        qrCodeSecret: 'valid-secret-token',
        qrCodeExpiresAt: futureDate,
      });
      mockPrisma.player.findUnique.mockResolvedValue({
        id: 'player-1',
        status: 'ACTIVE',
      });
      mockPrisma.playerEnrollment.findFirst.mockResolvedValue(null);

      await expect(
        service.checkInViaQr(tenantContext, 'session-1', {
          token: 'valid-secret-token',
          playerId: 'player-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects expired QR token', async () => {
      const pastDate = new Date(Date.now() - 5000);
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'IN_PROGRESS',
        ...OPEN_SESSION_TIMES,
        qrCodeSecret: 'valid-secret-token',
        qrCodeExpiresAt: pastDate,
      });

      await expect(
        service.checkInViaQr(tenantContext, 'session-1', {
          token: 'valid-secret-token',
          playerId: 'player-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('closeSession', () => {
    it('closes session and records closing actor and timestamp', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'SCHEDULED',
      });
      mockPrisma.attendanceSession.update.mockResolvedValue({
        id: 'session-1',
        status: 'CLOSED',
      });

      const result = await service.closeSession(tenantContext, 'session-1');
      expect(result.status).toBe('CLOSED');
      expect(mockPrisma.attendanceSession.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'CLOSED',
            closedByUserId: tenantContext.actorUserId,
          }),
        }),
      );
    });

    it('rejects closing an already closed session', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-1',
        branchId: tenantContext.branchId,
        status: 'CLOSED',
      });

      await expect(service.closeSession(tenantContext, 'session-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('correctAttendance', () => {
    it('creates immutable correction record and increments version', async () => {
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-1',
        sessionId: 'session-1',
        playerId: 'player-1',
        version: 2,
        status: 'ABSENT',
        session: { branchId: tenantContext.branchId },
      });
      mockPrisma.attendanceRecord.update.mockResolvedValue({
        id: 'rec-1',
        version: 3,
        status: 'PRESENT',
      });
      mockPrisma.attendanceCorrection.create.mockResolvedValue({
        id: 'corr-1',
        reason: 'Player arrived late from traffic',
      });

      const result = await service.correctAttendance(tenantContext, {
        recordId: '00000000-0000-4000-8000-000000000501',
        newStatus: 'PRESENT',
        reason: 'Player arrived late from traffic',
        expectedVersion: 2,
      });

      expect(result.record.version).toBe(3);
      expect(mockPrisma.attendanceCorrection.create).toHaveBeenCalled();
      expect(mockPrisma.attendanceEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            newStatus: 'PRESENT',
            previousStatus: 'ABSENT',
          }),
        }),
      );
    });
  });

  describe('getAttendanceReports', () => {
    it('aggregates rate and breakdown by group and branch', async () => {
      mockPrisma.attendanceSession.findMany.mockResolvedValue([
        {
          id: 's1',
          branchId: 'b1',
          groupId: 'g1',
          groupName: 'U12',
          branch: { id: 'b1', name: 'Main' },
        },
      ]);
      mockPrisma.attendanceRecord.groupBy.mockResolvedValue([
        { sessionId: 's1', status: 'PRESENT', _count: { _all: 2 } },
        { sessionId: 's1', status: 'LATE', _count: { _all: 1 } },
        { sessionId: 's1', status: 'ABSENT', _count: { _all: 1 } },
      ]);

      const report = await service.getAttendanceReports(tenantContext, {});
      expect(report.totalSessions).toBe(1);
      expect(report.totalRecords).toBe(4);
      expect(report.presentCount).toBe(2);
      expect(report.lateCount).toBe(1);
      expect(report.absentCount).toBe(1);
      expect(report.attendanceRate).toBe(75); // (2+1)/4 = 75%
      expect(report.byGroup).toHaveLength(1);
      expect(report.byBranch).toHaveLength(1);
    });
  });

  describe('scanPlayerQr', () => {
    const mockSession = {
      id: '00000000-0000-4000-8000-000000000301',
      tenantId: tenantContext.tenantId,
      branchId: tenantContext.branchId,
      groupName: 'U14 Boys',
      sessionDate: new Date('2026-10-22T00:00:00Z'),
      startTime: '10:00',
      endTime: '11:30',
      status: 'SCHEDULED',
      branch: { id: tenantContext.branchId, name: 'فرع مدينة نصر' },
    };

    const mockPlayer = {
      id: '00000000-0000-4000-8000-000000000401',
      tenantId: tenantContext.tenantId,
      firstName: 'أحمد',
      lastName: 'حسام',
      qrCardCode: 'card_hex_code_123',
      membershipNumber: 'ACAD-2026-401',
      photoUrl: null,
      status: 'ACTIVE',
      qrCardRevokedAt: null,
    };

    it('records on-time check-in (PRESENT) when scanned within grace period', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue(mockPlayer);
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue(null);
      mockPrisma.attendanceRecord.create.mockResolvedValue({
        id: 'rec-1',
        sessionId: mockSession.id,
        playerId: mockPlayer.id,
        status: 'PRESENT',
        checkInTime: new Date(),
        version: 1,
      });

      const scanTime = new Date('2026-10-22T07:05:00Z');
      const res = await service.scanPlayerQr(tenantContext, mockSession.id, {
        qrCardCode: 'card_hex_code_123',
        deviceObservedTime: scanTime.toISOString(),
      });

      expect(res.success).toBe(true);
      expect(res.alreadyCheckedIn).toBe(false);
      expect(res.status).toBe('PRESENT');
      expect(res.latenessMinutes).toBe(0);
      expect(res.player.id).toBe(mockPlayer.id);
      expect(mockPrisma.attendanceEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            source: 'QR_CHECKIN',
            newStatus: 'PRESENT',
          }),
        }),
      );
    });

    it('records late check-in (LATE) when scanned after grace period', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue(mockPlayer);
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue(null);
      mockPrisma.attendanceRecord.create.mockResolvedValue({
        id: 'rec-1',
        sessionId: mockSession.id,
        playerId: mockPlayer.id,
        status: 'LATE',
        checkInTime: new Date(),
        version: 1,
      });

      const scanTime = new Date('2026-10-22T07:35:00Z');
      const res = await service.scanPlayerQr(tenantContext, mockSession.id, {
        qrCardCode: 'card_hex_code_123',
        deviceObservedTime: scanTime.toISOString(),
      });

      expect(res.success).toBe(true);
      expect(res.status).toBe('LATE');
      expect(res.latenessMinutes).toBe(35);
      expect(mockPrisma.attendanceEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            source: 'QR_CHECKIN',
            newStatus: 'LATE',
          }),
        }),
      );
    });

    it('handles idempotent duplicate scan if already checked in', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue(mockPlayer);
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-1',
        sessionId: mockSession.id,
        playerId: mockPlayer.id,
        status: 'PRESENT',
        checkInTime: new Date('2026-10-22T07:02:00Z'),
        version: 1,
      });

      const res = await service.scanPlayerQr(tenantContext, mockSession.id, {
        qrCardCode: 'card_hex_code_123',
      });

      expect(res.success).toBe(true);
      expect(res.alreadyCheckedIn).toBe(true);
      expect(res.status).toBe('PRESENT');
      expect(mockPrisma.attendanceRecord.create).not.toHaveBeenCalled();
      expect(mockPrisma.attendanceRecord.update).not.toHaveBeenCalled();
    });

    it('rejects scan when card code is not found', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue(null);

      await expect(
        service.scanPlayerQr(tenantContext, mockSession.id, {
          qrCardCode: 'non_existent_code',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects scan when card is revoked', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue({
        ...mockPlayer,
        qrCardRevokedAt: new Date(),
      });

      await expect(
        service.scanPlayerQr(tenantContext, mockSession.id, {
          qrCardCode: 'card_hex_code_123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects scan when player is not enrolled in session branch', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue(mockPlayer);
      mockPrisma.playerEnrollment.findFirst.mockResolvedValue(null);

      await expect(
        service.scanPlayerQr(tenantContext, mockSession.id, {
          qrCardCode: 'card_hex_code_123',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('syncOfflineBatch', () => {
    const mockSession = {
      id: '00000000-0000-4000-8000-000000000301',
      tenantId: tenantContext.tenantId,
      branchId: tenantContext.branchId,
      sessionDate: new Date('2026-10-22T00:00:00Z'),
      startTime: '10:00',
      endTime: '11:30',
      status: 'SCHEDULED',
    };

    it('syncs offline scans batch and flags isOfflineSync true', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue({
        id: 'player-1',
        firstName: 'عمر',
        lastName: 'نور',
        qrCardRevokedAt: null,
      });
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue(null);
      mockPrisma.attendanceRecord.create.mockResolvedValue({
        id: 'rec-1',
        status: 'PRESENT',
      });

      const batch = {
        sessionId: mockSession.id,
        items: [
          {
            operationId: '00000000-0000-4000-8000-000000000501',
            qrCardCode: 'offline_card_1',
            deviceObservedTime: '2026-10-22T07:05:00Z',
          },
        ],
      };

      const res = await service.syncOfflineBatch(tenantContext, batch);

      expect(res.syncedCount).toBe(1);
      expect(res.failedCount).toBe(0);
      expect(res.results[0]?.success).toBe(true);
      expect(mockPrisma.attendanceRecord.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            isOfflineSync: true,
            syncStatus: 'CONFIRMED',
          }),
        }),
      );
    });

    it('gracefully handles invalid codes in batch without aborting entire sync', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue(mockSession);
      mockPrisma.player.findFirst.mockResolvedValue(null);

      const batch = {
        sessionId: mockSession.id,
        items: [
          {
            operationId: '00000000-0000-4000-8000-000000000502',
            qrCardCode: 'bad_card',
            deviceObservedTime: '2026-10-22T07:05:00Z',
          },
        ],
      };

      const res = await service.syncOfflineBatch(tenantContext, batch);

      expect(res.syncedCount).toBe(0);
      expect(res.failedCount).toBe(1);
      expect(res.results[0]?.success).toBe(false);
    });
  });

  describe('Coach attendance restrictions & session window enforcement', () => {
    const coachContext: TenantContext = {
      tenantId: tenantContext.tenantId,
      branchId: tenantContext.branchId,
      actorUserId: 'coach-user-123',
      locale: tenantContext.locale,
      role: 'COACH',
    };

    it('refuses a coach on a session they are not assigned to', async () => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-other',
        tenantId: tenantContext.tenantId,
        branchId: tenantContext.branchId,
        coachUserId: 'another-coach',
        groupId: 'group-1',
        ...OPEN_SESSION_TIMES,
        status: 'SCHEDULED',
      });
      mockPrisma.groupCoach.findFirst.mockResolvedValue(null);

      await expect(
        service.recordAttendance(coachContext, {
          sessionId: 'session-other',
          playerId: 'player-1',
          status: 'PRESENT',
          idempotencyKey: 'idem-coach-1',
        }),
      ).rejects.toThrow('Coaches can only record attendance for sessions they are assigned to');
    });

    it.each([
      ['the session coach', { coachUserId: 'SELF', groupId: null }, null],
      [
        'a coach of the session group',
        { coachUserId: 'another-coach', groupId: 'group-1' },
        { id: 'gc-1' },
      ],
    ])('lets %s past the coach rule', async (_label, sessionPatch, groupCoachRow) => {
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-assigned',
        tenantId: tenantContext.tenantId,
        branchId: tenantContext.branchId,
        ...OPEN_SESSION_TIMES,
        status: 'SCHEDULED',
        ...sessionPatch,
        coachUserId:
          sessionPatch.coachUserId === 'SELF' ? coachContext.actorUserId : sessionPatch.coachUserId,
      });
      mockPrisma.groupCoach.findFirst.mockResolvedValue(groupCoachRow);

      const outcome = await service
        .recordAttendance(coachContext, {
          sessionId: 'session-assigned',
          playerId: 'player-1',
          status: 'PRESENT',
          idempotencyKey: 'idem-coach-2',
        })
        .catch((e: Error) => e);
      // Later steps may still fail on the minimal mocks; the coach rule itself must not refuse.
      expect(String((outcome as Error)?.message ?? '')).not.toContain('assigned to');
    });

    it.each([
      ['the window opens', '2026-10-22T06:44:00Z', 'ATTENDANCE_NOT_OPEN_YET'],
      ['the session ended', '2026-10-22T08:30:00Z', 'ATTENDANCE_CLOSED'],
      ['the session is next week', '2026-10-15T07:30:00Z', 'ATTENDANCE_NOT_OPEN_YET'],
    ])('refuses attendance before %s (owner decision 2026-11-28)', async (_label, now, code) => {
      vi.setSystemTime(new Date(now));
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-window',
        tenantId: tenantContext.tenantId,
        branchId: tenantContext.branchId,
        coachUserId: 'coach-1',
        groupId: null,
        ...OPEN_SESSION_TIMES,
        status: 'SCHEDULED',
      });

      const outcome = await service
        .recordAttendance(tenantContext, {
          sessionId: 'session-window',
          playerId: 'player-1',
          status: 'PRESENT',
          idempotencyKey: 'idem-window',
        })
        .catch((e: BadRequestException) => e);
      expect(outcome).toBeInstanceOf(BadRequestException);
      expect((outcome as BadRequestException).getResponse()).toMatchObject({ code });
      expect(mockPrisma.attendanceRecord.update).not.toHaveBeenCalled();
    });

    it('accepts a mark saved offline during the session after it closed by itself (2026-11-29)', async () => {
      vi.setSystemTime(new Date('2026-10-22T10:00:00Z')); // 13:00 Cairo, 1.5 h after the end
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-offline',
        tenantId: tenantContext.tenantId,
        branchId: tenantContext.branchId,
        coachUserId: 'coach-1',
        groupId: null,
        ...OPEN_SESSION_TIMES,
        status: 'CLOSED',
        closedByUserId: null,
      });
      mockPrisma.attendanceRecord.findUnique.mockResolvedValue({
        id: 'rec-off',
        status: 'UNMARKED',
        version: 1,
        checkInTime: null,
      });
      mockPrisma.attendanceRecord.update.mockResolvedValue({
        id: 'rec-off',
        sessionId: 'session-offline',
        playerId: 'player-1',
        status: 'PRESENT',
        version: 2,
      });
      mockPrisma.player.findUnique.mockResolvedValue({
        firstName: 'A',
        lastName: 'B',
        photoUrl: null,
      });

      await service.recordAttendance(tenantContext, {
        sessionId: 'session-offline',
        playerId: 'player-1',
        status: 'PRESENT',
        idempotencyKey: 'idem-offline',
        deviceObservedTime: '2026-10-22T07:20:00Z',
      });
      expect(mockPrisma.attendanceRecord.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isOfflineSync: true, status: 'PRESENT' }),
        }),
      );
    });

    it('refuses an offline mark on a session closed by staff', async () => {
      vi.setSystemTime(new Date('2026-10-22T10:00:00Z'));
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-offline',
        tenantId: tenantContext.tenantId,
        branchId: tenantContext.branchId,
        ...OPEN_SESSION_TIMES,
        status: 'CLOSED',
        closedByUserId: 'manager-1',
      });
      await expect(
        service.recordAttendance(tenantContext, {
          sessionId: 'session-offline',
          playerId: 'player-1',
          status: 'PRESENT',
          idempotencyKey: 'idem-offline-2',
          deviceObservedTime: '2026-10-22T07:20:00Z',
        }),
      ).rejects.toThrow('closed session');
    });

    it('opens 15 minutes before the start', async () => {
      vi.setSystemTime(new Date('2026-10-22T06:45:00Z'));
      mockPrisma.attendanceSession.findUnique.mockResolvedValue({
        id: 'session-window',
        tenantId: tenantContext.tenantId,
        branchId: tenantContext.branchId,
        coachUserId: 'coach-1',
        groupId: null,
        ...OPEN_SESSION_TIMES,
        status: 'SCHEDULED',
      });
      const outcome = await service
        .recordAttendance(tenantContext, {
          sessionId: 'session-window',
          playerId: 'player-1',
          status: 'PRESENT',
          idempotencyKey: 'idem-window-open',
        })
        .catch((e: Error) => e);
      expect(JSON.stringify((outcome as BadRequestException)?.getResponse?.() ?? '')).not.toMatch(
        /ATTENDANCE_(NOT_OPEN_YET|CLOSED)/,
      );
    });
  });

  describe('listSessions (delegated to AttendanceRosterService)', () => {
    it('returns the roster page shape; an empty result reports totalPages 0', async () => {
      const groupBy = vi.fn().mockResolvedValue([]);
      Object.assign(mockPrisma.attendanceSession, { groupBy });
      mockPrisma.attendanceSession.findMany.mockResolvedValue([]);

      const result = await service.listSessions(tenantContext, { page: 2, limit: 10 });

      expect(result).toEqual({ items: [], total: 0, page: 2, limit: 10, totalPages: 0 });
      // Paged by sheet: groups finished together are one session (owner decision 2026-12-29).
      expect(groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          by: ['sheetId'],
          where: expect.objectContaining({ tenantId: tenantContext.tenantId }),
          skip: 10,
          take: 10,
        }),
      );
    });

    it('2026-12-29: groups finished together are one item with a section per group', async () => {
      const row = (id: string, groupName: string, branch: string, statuses: string[]) => ({
        id,
        tenantId: tenantContext.tenantId,
        sheetId: 'sheet-1',
        branchId: `b-${branch}`,
        branch: { name: branch },
        groupId: `g-${id}`,
        groupName,
        coachUserId: null,
        coachUser: null,
        sport: 'FOOTBALL',
        sessionDate: new Date('2026-12-29T00:00:00Z'),
        startTime: id === 's1' ? '17:00' : '18:00',
        endTime: id === 's1' ? '18:00' : '19:30',
        status: 'CLOSED',
        closedAt: null,
        createdAt: new Date(),
        records: statuses.map((status) => ({ status })),
      });
      Object.assign(mockPrisma.attendanceSession, {
        groupBy: vi.fn().mockResolvedValue([{ sheetId: 'sheet-1' }]),
      });
      mockPrisma.attendanceSession.findMany.mockResolvedValue([
        row('s2', 'U14', 'Zayed', ['LATE']),
        row('s1', 'U12', 'Main', ['PRESENT', 'ABSENT']),
      ]);

      const { items, total } = await service.listSessions(tenantContext, { page: 1, limit: 10 });
      expect(total).toBe(1);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        id: 's1',
        sheetId: 'sheet-1',
        groupName: 'U12, U14',
        branchName: 'Main, Zayed',
        startTime: '17:00',
        endTime: '19:30',
        totalExpected: 3,
        totalPresent: 1,
        totalLate: 1,
        totalAbsent: 1,
      });
      expect(items[0]!.sections?.map((s) => s.groupName)).toEqual(['U12', 'U14']);
    });
  });
});
