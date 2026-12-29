import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { TenantContext } from '@academy/shared';
import { AttendanceChangeRequestService } from './attendance-change-request.service';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';

const TENANT = '00000000-0000-4000-8000-000000000401';
const SESSION = '00000000-0000-4000-8000-000000000411';
const PLAYER = '00000000-0000-4000-8000-000000000421';
const REQ = '00000000-0000-4000-8000-000000000431';

const ctx = (role: 'OWNER' | 'MANAGER' | 'COACH', actorUserId: string): TenantContext => ({
  tenantId: TENANT,
  actorUserId,
  role,
  locale: 'ar',
});
const owner = ctx('OWNER', 'owner-1');
const coach = ctx('COACH', 'coach-1');
const admin = ctx('MANAGER', 'admin-1');

/** Owner decision 2026-12-28: a closed session changes only through a request the owner approves. */
describe('AttendanceChangeRequestService', () => {
  let tx: Record<string, any>;
  let requests: Array<Record<string, any>>;
  let record: Record<string, any> | null;
  let notifications: { createNotification: ReturnType<typeof vi.fn> };
  let service: AttendanceChangeRequestService;

  const full = (r: Record<string, any>) => ({
    ...r,
    session: {
      groupName: 'U12',
      sessionDate: new Date('2026-12-28T00:00:00Z'),
      startTime: '17:00',
      branch: { name: 'Main' },
    },
    player: { firstName: 'Omar', lastName: 'Ali' },
    requestedBy: { name: 'Coach Hassan' },
    decidedBy: r.decidedByUserId ? { name: 'Owner' } : null,
  });

  beforeEach(() => {
    requests = [];
    record = { id: 'rec-1', status: 'ABSENT', version: 3, checkInTime: null };
    tx = {
      attendanceSession: {
        findUnique: vi.fn().mockResolvedValue({ id: SESSION, status: 'CLOSED' }),
      },
      player: { findUnique: vi.fn().mockResolvedValue({ id: PLAYER }) },
      attendanceChangeRequest: {
        findFirst: vi.fn(() =>
          Promise.resolve(requests.find((r) => r.status === 'PENDING') ?? null),
        ),
        create: vi.fn(({ data }) => {
          const r = {
            id: REQ,
            status: 'PENDING',
            decidedAt: null,
            decisionNote: null,
            createdAt: new Date(),
            ...data,
          };
          requests.push(r);
          return Promise.resolve(r);
        }),
        findUnique: vi.fn(() => Promise.resolve(requests[0] ?? null)),
        findUniqueOrThrow: vi.fn(() => Promise.resolve(full(requests[0]!))),
        updateMany: vi.fn(({ where, data }) => {
          const r = requests.find((x) => x.id === where.id && x.status === where.status);
          if (!r) return Promise.resolve({ count: 0 });
          Object.assign(r, data);
          return Promise.resolve({ count: 1 });
        }),
        findMany: vi.fn(() => Promise.resolve(requests.map(full))),
      },
      attendanceRecord: {
        findUnique: vi.fn(() => Promise.resolve(record)),
        create: vi.fn(({ data }) => Promise.resolve({ id: 'rec-new', checkInTime: null, ...data })),
        update: vi.fn(({ data }) => {
          if (record) Object.assign(record, data);
          return Promise.resolve(record ?? data);
        }),
      },
      attendanceCorrection: { create: vi.fn().mockResolvedValue({}) },
      attendanceEvent: { create: vi.fn().mockResolvedValue({}) },
      tenantMembership: {
        findMany: vi.fn().mockResolvedValue([{ userId: 'owner-1' }, { userId: 'admin-1' }]),
        // The coach's own membership: not allowed to change closed sessions unless a test says so.
        findFirst: vi.fn().mockResolvedValue({ canCorrectAttendance: false }),
      },
    };
    notifications = { createNotification: vi.fn().mockResolvedValue({ id: 'n1' }) };
    service = new AttendanceChangeRequestService(
      { withTenantTransaction: vi.fn((_c, fn) => fn(tx)) } as unknown as PrismaService,
      { logEvent: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      notifications as unknown as NotificationsService,
    );
  });

  const dto = {
    sessionId: SESSION,
    playerId: PLAYER,
    requestedStatus: 'PRESENT' as const,
    reason: 'Came late, card not scanned',
  };

  it('a coach without the permission sends a request; the owner and the admins are notified', async () => {
    const item = await service.create(coach, dto);
    expect(item).toMatchObject({
      status: 'PENDING',
      requestedStatus: 'PRESENT',
      playerName: 'Omar Ali',
    });
    expect(tx.attendanceRecord.update).not.toHaveBeenCalled();
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner-1', href: '/attendance/requests' }),
    );
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'admin-1' }),
    );
  });

  it('2026-12-29: the reason is optional, and the change is still kept in the history', async () => {
    const item = await service.create(owner, { ...dto, reason: undefined });
    expect(item).toMatchObject({ status: 'APPROVED', reason: null });
    expect(record?.status).toBe('PRESENT');
    expect(tx.attendanceCorrection.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ reason: 'Approved change request', newStatus: 'PRESENT' }),
    });
  });

  it('a coach given the permission changes it directly', async () => {
    tx.tenantMembership.findFirst.mockResolvedValue({ canCorrectAttendance: true });
    const item = await service.create(coach, dto);
    expect(item.status).toBe('APPROVED');
    expect(record?.status).toBe('PRESENT');
    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it('an admin changes it directly (owner decision 2026-12-28)', async () => {
    const item = await service.create(admin, dto);
    expect(item.status).toBe('APPROVED');
    expect(record?.status).toBe('PRESENT');
  });

  it('only for a closed session, and one open request per player and session', async () => {
    tx.attendanceSession.findUnique.mockResolvedValueOnce({ id: SESSION, status: 'SCHEDULED' });
    await expect(service.create(coach, dto)).rejects.toBeInstanceOf(BadRequestException);
    await service.create(coach, dto);
    await expect(service.create(coach, dto)).rejects.toBeInstanceOf(ConflictException);
  });

  it('the owner approves: the record changes through the correction history', async () => {
    await service.create(coach, dto);
    const item = await service.approve(owner, REQ, { note: 'ok' });
    expect(item.status).toBe('APPROVED');
    expect(record).toMatchObject({ status: 'PRESENT', version: 4 });
    expect(tx.attendanceCorrection.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          previousStatus: 'ABSENT',
          newStatus: 'PRESENT',
          correctedByUserId: 'owner-1',
        }),
      }),
    );
    expect(tx.attendanceEvent.create).toHaveBeenCalledTimes(1);
    // The coach hears back.
    expect(notifications.createNotification).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'coach-1', title: 'Attendance change approved' }),
    );
    // Deciding twice is refused.
    await expect(service.approve(owner, REQ, {})).rejects.toBeInstanceOf(ConflictException);
  });

  it('a rejection changes nothing', async () => {
    await service.create(coach, dto);
    const item = await service.reject(owner, REQ, { note: 'not true' });
    expect(item.status).toBe('REJECTED');
    expect(tx.attendanceRecord.update).not.toHaveBeenCalled();
  });

  it('an admin approves too; a coach never decides', async () => {
    await service.create(coach, dto);
    await expect(service.reject(coach, REQ, {})).rejects.toBeInstanceOf(ForbiddenException);
    const item = await service.approve(admin, REQ, {});
    expect(item.status).toBe('APPROVED');
    expect(record?.status).toBe('PRESENT');
  });

  it("the owner's own request applies at once", async () => {
    const item = await service.create(owner, dto);
    expect(item.status).toBe('APPROVED');
    expect(record?.status).toBe('PRESENT');
    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it('a player who was not on the sheet gets a record on approval', async () => {
    record = null;
    await service.create(owner, dto);
    expect(tx.attendanceRecord.create).toHaveBeenCalled();
  });
});
