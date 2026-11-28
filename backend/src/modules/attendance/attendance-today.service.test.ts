import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BadRequestException, NotFoundException } from '@nestjs/common';
import type { TenantContext } from '@academy/shared';
import { AttendanceTodayService } from './attendance-today.service';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';

const TENANT = '00000000-0000-4000-8000-000000000201';
const BRANCH = '00000000-0000-4000-8000-000000000211';
const GROUP = '00000000-0000-4000-8000-000000000221';
const COACH = '00000000-0000-4000-8000-000000000241';
// Thursday 2026-12-10, 17:30 in Cairo (UTC+2).
const NOW = new Date('2026-12-10T15:30:00Z');
const TODAY = new Date('2026-12-10T00:00:00Z');

const manager: TenantContext = {
  tenantId: TENANT,
  actorUserId: 'manager-1',
  role: 'MANAGER',
  locale: 'ar',
};
const coach: TenantContext = {
  tenantId: TENANT,
  branchId: BRANCH,
  actorUserId: COACH,
  role: 'COACH',
  locale: 'ar',
};

function group(overrides: Record<string, unknown> = {}) {
  return {
    id: GROUP,
    name: 'U14',
    branchId: BRANCH,
    sport: 'FOOTBALL',
    status: 'ACTIVE',
    branch: { name: 'Main' },
    coaches: [{ coachUserId: COACH, isHeadCoach: true }],
    // Thursday (4) 17:00–19:00 and Thursday 20:00–21:00.
    schedules: [
      {
        id: 's1',
        dayOfWeek: 4,
        startTime: '17:00',
        endTime: '19:00',
        location: 'Pitch 1',
        status: 'ACTIVE',
      },
      {
        id: 's2',
        dayOfWeek: 4,
        startTime: '20:00',
        endTime: '21:00',
        location: null,
        status: 'ACTIVE',
      },
    ],
    members: [{ playerId: 'p1' }, { playerId: 'p2' }],
    _count: { members: 2 },
    ...overrides,
  };
}

describe('AttendanceTodayService (owner decision 2026-11-28)', () => {
  let tx: Record<string, any>;
  let audit: { logEvent: ReturnType<typeof vi.fn> };
  let service: AttendanceTodayService;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo' }) },
      trainingGroup: { findMany: vi.fn(), findUnique: vi.fn() },
      attendanceSession: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      attendanceRecord: { createMany: vi.fn() },
      scheduleException: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const prisma = { withTenantTransaction: vi.fn(async (_o, fn) => fn(tx)) };
    audit = { logEvent: vi.fn() };
    service = new AttendanceTodayService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('listToday', () => {
    it('lists the timetable of today with each window, and joins the session already opened', async () => {
      tx.trainingGroup.findMany.mockResolvedValue([group()]);
      tx.attendanceSession.findMany.mockResolvedValue([
        {
          id: '00000000-0000-4000-8000-000000000301',
          groupId: GROUP,
          groupName: 'U14',
          branchId: BRANCH,
          branch: { name: 'Main' },
          sessionDate: TODAY,
          startTime: '17:00',
          endTime: '19:00',
          status: 'SCHEDULED',
          records: [{ status: 'PRESENT' }, { status: 'UNMARKED' }],
        },
      ]);

      const result = await service.listToday(manager);

      expect(result.date).toBe('2026-12-10');
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toMatchObject({
        sessionId: '00000000-0000-4000-8000-000000000301',
        source: 'TIMETABLE',
        startTime: '17:00',
        attendanceWindow: 'OPEN',
        totalExpected: 2,
        totalMarked: 1,
        location: 'Pitch 1',
      });
      expect(result.items[1]).toMatchObject({
        sessionId: null,
        key: `${GROUP}|2026-12-10|20:00`,
        attendanceWindow: 'UPCOMING',
        attendanceOpensAt: '2026-12-10T17:45:00.000Z',
      });
      // Sessions whose end passed are closed before reading.
      expect(tx.$executeRaw).toHaveBeenCalled();
    });

    it('leaves out an occurrence cancelled for today and shows a session created by hand', async () => {
      tx.trainingGroup.findMany.mockResolvedValue([group({ schedules: [group().schedules[0]] })]);
      tx.scheduleException.findMany.mockResolvedValue([
        {
          id: 'x1',
          groupId: GROUP,
          kind: 'CANCELLED',
          scheduleId: 's1',
          originalDate: TODAY,
          sessionDate: null,
          startTime: null,
          endTime: null,
          location: null,
          reason: 'Pitch closed',
        },
      ]);
      tx.attendanceSession.findMany.mockResolvedValue([
        {
          id: '00000000-0000-4000-8000-000000000302',
          groupId: null,
          groupName: 'Trial day',
          branchId: BRANCH,
          branch: { name: 'Main' },
          sessionDate: TODAY,
          startTime: '15:00',
          endTime: '16:00',
          status: 'CLOSED',
          records: [],
        },
      ]);

      const result = await service.listToday(manager);

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ source: 'MANUAL', attendanceWindow: 'ENDED' });
    });

    it('limits a coach to the groups they coach', async () => {
      tx.trainingGroup.findMany.mockResolvedValue([]);
      await service.listToday(coach);
      expect(tx.trainingGroup.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            branchId: BRANCH,
            coaches: { some: { coachUserId: COACH } },
          }),
        }),
      );
    });
  });

  describe('startTimetableSession', () => {
    const request = { groupId: GROUP, date: '2026-12-10', startTime: '17:00' };

    it('creates the session of the occurrence with the active players as its roster', async () => {
      tx.trainingGroup.findUnique.mockResolvedValue(group());
      tx.attendanceSession.findFirst.mockResolvedValue(null);
      tx.attendanceSession.create.mockResolvedValue({ id: 'new-session' });

      const result = await service.startTimetableSession(coach, request);

      expect(result).toEqual({ sessionId: 'new-session', created: true });
      expect(tx.attendanceSession.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          groupId: GROUP,
          coachUserId: COACH,
          startTime: '17:00',
          endTime: '19:00',
          sessionDate: TODAY,
        }),
      });
      expect(tx.attendanceRecord.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({ playerId: 'p1', status: 'UNMARKED' }),
          expect.objectContaining({ playerId: 'p2', status: 'UNMARKED' }),
        ],
      });
      expect(audit.logEvent).toHaveBeenCalled();
    });

    it('reuses the session when it was already opened', async () => {
      tx.trainingGroup.findUnique.mockResolvedValue(group());
      tx.attendanceSession.findFirst.mockResolvedValue({ id: 'existing' });

      const result = await service.startTimetableSession(coach, request);

      expect(result).toEqual({ sessionId: 'existing', created: false });
      expect(tx.attendanceSession.create).not.toHaveBeenCalled();
    });

    it('refuses before the window opens', async () => {
      tx.trainingGroup.findUnique.mockResolvedValue(group());
      const outcome = await service
        .startTimetableSession(coach, { ...request, startTime: '20:00' })
        .catch((e: BadRequestException) => e);
      expect((outcome as BadRequestException).getResponse()).toMatchObject({
        code: 'ATTENDANCE_NOT_OPEN_YET',
      });
      expect(tx.attendanceSession.create).not.toHaveBeenCalled();
    });

    it('refuses a coach of another group, a time with no session, and another day', async () => {
      tx.trainingGroup.findUnique.mockResolvedValue(
        group({ coaches: [{ coachUserId: 'x', isHeadCoach: true }] }),
      );
      await expect(service.startTimetableSession(coach, request)).rejects.toThrow(
        NotFoundException,
      );

      tx.trainingGroup.findUnique.mockResolvedValue(group());
      await expect(
        service.startTimetableSession(coach, { ...request, startTime: '18:00' }),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.startTimetableSession(coach, { ...request, date: '2026-12-11' }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
