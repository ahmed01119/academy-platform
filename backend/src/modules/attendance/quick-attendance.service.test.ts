import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { GroupOccurrenceStatus, TenantContext } from '@academy/shared';
import {
  QuickAttendanceService,
  addMinutesSameDay,
  allocatePayment,
  clockNow,
  pickNewSessionSlot,
  pickOccurrence,
} from './quick-attendance.service';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { PlayersService } from '../players/players.service';
import type { GroupsService } from '../groups/groups.service';
import type { FinanceService } from '../finance/finance.service';
import { SubscriptionSettingsService } from '../finance/subscription-settings.service';

const TENANT = '00000000-0000-4000-8000-000000000301';
const BRANCH = '00000000-0000-4000-8000-000000000311';
const OTHER_BRANCH = '00000000-0000-4000-8000-000000000312';
const G_TODAY = '00000000-0000-4000-8000-000000000321'; // trains today 17:00-19:00
const G_FREE = '00000000-0000-4000-8000-000000000322'; // no slot today
const G_OTHER = '00000000-0000-4000-8000-000000000323'; // another branch, no slot today
const COACH = '00000000-0000-4000-8000-000000000341';
const P1 = '00000000-0000-4000-8000-000000000351';
const P2 = '00000000-0000-4000-8000-000000000352';
const P3 = '00000000-0000-4000-8000-000000000353';
const P4 = '00000000-0000-4000-8000-000000000354';
// Thursday 2026-12-10, 17:30 in Cairo (UTC+2).
const NOW = new Date('2026-12-10T15:30:00Z');
const TODAY = '2026-12-10';

const coach: TenantContext = {
  tenantId: TENANT,
  branchId: BRANCH,
  actorUserId: COACH,
  role: 'COACH',
  locale: 'ar',
};

const slot = (startTime: string, endTime: string, status: GroupOccurrenceStatus = 'SCHEDULED') => ({
  startTime,
  endTime,
  status,
});

describe('quick attendance helpers', () => {
  it('reads the academy clock and keeps a quick session on its day', () => {
    expect(clockNow('Africa/Cairo', NOW)).toBe('17:30');
    expect(addMinutesSameDay('17:30', 90)).toBe('19:00');
    expect(addMinutesSameDay('23:00', 90)).toBe('23:59');
  });

  it('picks the slot whose window is open, else the nearest one, never a cancelled one', () => {
    const slots = [slot('09:00', '10:00'), slot('17:00', '19:00'), slot('20:00', '21:00')];
    expect(pickOccurrence(slots, TODAY, 'Africa/Cairo', NOW)?.startTime).toBe('17:00');
    const later = new Date('2026-12-10T17:40:00Z'); // 19:40, between the two evening slots
    expect(pickOccurrence(slots, TODAY, 'Africa/Cairo', later)?.startTime).toBe('20:00');
    expect(
      pickOccurrence([slot('17:00', '19:00', 'CANCELLED')], TODAY, 'Africa/Cairo', NOW),
    ).toBeNull();
  });

  it('gives another session a slot that has opened and is not closed, never one still to come', () => {
    const slots = [slot('09:00', '10:00'), slot('17:00', '19:00'), slot('20:00', '21:00')];
    const pick = (closed: string[]) =>
      pickNewSessionSlot(slots, new Set(closed), TODAY, 'Africa/Cairo', NOW)?.startTime ?? null;
    expect(pick([])).toBe('17:00');
    expect(pick(['17:00'])).toBe('09:00');
    expect(pick(['09:00', '17:00'])).toBeNull();
  });
});

describe('QuickAttendanceService.finish (owner decision 2026-12-28)', () => {
  let tx: Record<string, any>;
  let records: Array<Record<string, any>>;
  let service: QuickAttendanceService;
  let audit: { logEvent: ReturnType<typeof vi.fn> };

  const groups = [
    {
      id: G_TODAY,
      name: 'U12',
      branchId: BRANCH,
      branch: { name: 'Nasr City', status: 'ACTIVE' },
      sport: 'FOOTBALL',
      status: 'ACTIVE',
      coaches: [{ coachUserId: 'other-coach', isHeadCoach: true }],
      schedules: [
        {
          id: 's1',
          dayOfWeek: 4,
          startTime: '17:00',
          endTime: '19:00',
          location: null,
          status: 'ACTIVE',
        },
      ],
      members: [{ playerId: P1 }, { playerId: P2 }, { playerId: P3 }],
    },
    {
      id: G_FREE,
      name: 'U14',
      branchId: BRANCH,
      branch: { name: 'Nasr City', status: 'ACTIVE' },
      sport: 'FOOTBALL',
      status: 'ACTIVE',
      coaches: [],
      schedules: [],
      members: [],
    },
    {
      id: G_OTHER,
      name: 'Zayed U12',
      branchId: OTHER_BRANCH,
      branch: { name: 'Sheikh Zayed', status: 'ACTIVE' },
      sport: 'FOOTBALL',
      status: 'ACTIVE',
      coaches: [],
      schedules: [],
      members: [],
    },
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    records = [];
    let seq = 0;
    tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo' }) },
      trainingGroup: {
        findMany: vi.fn(({ where }) =>
          Promise.resolve(groups.filter((g) => where.id.in.includes(g.id))),
        ),
      },
      playerEnrollment: {
        // P1-P4 are enrolled in the coach's branch; P4 also in the other branch.
        findMany: vi
          .fn()
          .mockResolvedValue([
            ...[P1, P2, P3, P4].map((playerId) => ({ playerId, branchId: BRANCH })),
            { playerId: P4, branchId: OTHER_BRANCH },
          ]),
      },
      scheduleException: { findMany: vi.fn().mockResolvedValue([]) },
      attendanceSession: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(({ data }) => Promise.resolve({ id: `session-${data.groupId}`, ...data })),
        update: vi.fn().mockResolvedValue({}),
      },
      attendanceRecord: {
        findMany: vi.fn(({ where }) =>
          Promise.resolve(
            records.filter(
              (r) =>
                r.sessionId === where.sessionId &&
                (!where.playerId || where.playerId.in.includes(r.playerId)),
            ),
          ),
        ),
        createMany: vi.fn(({ data }) => {
          for (const d of data) records.push({ id: `r${++seq}`, checkInTime: null, ...d });
          return Promise.resolve({ count: data.length });
        }),
        updateMany: vi.fn(({ where, data: { version, ...data } }) => {
          const changed = records.filter((x) => where.id.in.includes(x.id));
          for (const r of changed) {
            Object.assign(r, data, { version: r.version + version.increment });
          }
          return Promise.resolve({ count: changed.length });
        }),
      },
      attendanceEvent: { createMany: vi.fn().mockResolvedValue({}) },
      academyFinancialTransaction: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      sessionCashierClosing: { count: vi.fn().mockResolvedValue(0) },
    };
    const prisma = {
      withTenantTransaction: vi.fn((_ctx, fn) => fn(tx)),
    } as unknown as PrismaService;
    audit = { logEvent: vi.fn().mockResolvedValue(undefined) };
    service = new QuickAttendanceService(
      prisma,
      audit as unknown as AuditService,
      {} as PlayersService,
      {} as GroupsService,
      {} as FinanceService,
      {} as SubscriptionSettingsService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('splits the marks by group, uses the timetable time, records unmarked members absent', async () => {
    const res = await service.finish(coach, {
      date: TODAY,
      marks: [
        { playerId: P1, groupId: G_TODAY, status: 'PRESENT' },
        { playerId: P2, groupId: G_TODAY, status: 'LATE' },
        // P3 is a U12 member and was not marked; P4 belongs to no group and trained with U14.
        { playerId: P4, groupId: G_FREE, status: 'PRESENT' },
      ],
    });

    const u12 = res.sessions.find((s) => s.groupId === G_TODAY)!;
    expect(u12).toMatchObject({ startTime: '17:00', endTime: '19:00', created: true });
    expect(u12).toMatchObject({ present: 1, late: 1, absent: 1, excused: 0 });
    const u14 = res.sessions.find((s) => s.groupId === G_FREE)!;
    // No slot today: the time attendance was taken, for 90 minutes.
    expect(u14).toMatchObject({ startTime: '17:30', endTime: '19:00', present: 1, absent: 0 });

    const status = (playerId: string, groupId: string) =>
      records.find((r) => r.playerId === playerId && r.sessionId === `session-${groupId}`)?.status;
    expect(status(P1, G_TODAY)).toBe('PRESENT');
    expect(status(P2, G_TODAY)).toBe('LATE');
    expect(status(P3, G_TODAY)).toBe('ABSENT');
    expect(status(P4, G_FREE)).toBe('PRESENT');
    // The coach who took it leads the sessions he created.
    expect(tx.attendanceSession.create.mock.calls[0][0].data.coachUserId).toBe(COACH);
    // Every change is in the append-only stream.
    const events = tx.attendanceEvent.createMany.mock.calls.flatMap((c: any[]) => c[0].data);
    expect(events).toHaveLength(4);
    expect(events.find((e: any) => e.playerId === P3)).toMatchObject({
      previousStatus: 'UNMARKED',
      newStatus: 'ABSENT',
      reason: 'Quick attendance: not marked, recorded absent',
    });
    // Each mark is a new version of its record; who is absent has no arrival time.
    const recordOf = (playerId: string) => records.find((r) => r.playerId === playerId)!;
    expect(recordOf(P1)).toMatchObject({ version: 2, checkInTime: expect.any(Date) });
    expect(recordOf(P3)).toMatchObject({ version: 2, checkInTime: null });
    // Finishing closes each session for good (owner decision 2026-12-28).
    const closes = tx.attendanceSession.update.mock.calls.map((c: any[]) => c[0]);
    expect(closes).toHaveLength(2);
    for (const c of closes) {
      // Both groups are sections of the one session (owner decision 2026-12-29).
      expect(c.data).toMatchObject({
        status: 'CLOSED',
        closedByUserId: COACH,
        sheetId: res.sheetId,
      });
    }
  });

  it("counts what the session's players paid on the screen in its cashier (2026-12-30)", async () => {
    await service.finish(coach, {
      date: TODAY,
      marks: [
        { playerId: P1, groupId: G_TODAY, status: 'PRESENT' },
        { playerId: P3, groupId: G_FREE, status: 'PRESENT' },
      ],
    });
    const links = tx.academyFinancialTransaction.updateMany.mock.calls.map((c: any[]) => c[0]);
    expect(links).toHaveLength(2);
    const today = links.find((l: any) => l.data.sessionId === `session-${G_TODAY}`);
    // P3 trained with the other group, so his payment goes there. Midnight in Cairo is 22:00 UTC.
    expect(today.where).toMatchObject({
      playerId: { in: [P1, P2] },
      sessionId: null,
      idempotencyKey: { not: null },
      createdAt: { gte: new Date('2026-12-09T22:00:00Z') },
    });
    expect(links.find((l: any) => l.data.sessionId === `session-${G_FREE}`).where.playerId).toEqual(
      {
        in: [P3],
      },
    );
  });

  it('adds nothing to a session whose cashier is closed', async () => {
    tx.attendanceSession.findFirst.mockResolvedValue({
      id: 'open',
      groupId: G_TODAY,
      startTime: '17:00',
      endTime: '19:00',
      status: 'SCHEDULED',
    });
    tx.sessionCashierClosing.count.mockResolvedValue(1);
    await service.finish(coach, {
      date: TODAY,
      marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
    });
    expect(tx.academyFinancialTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('saves another session of the same group, leaving the closed one alone (2026-12-30)', async () => {
    const closed = { id: 'closed', groupId: G_TODAY, startTime: '17:00', status: 'CLOSED' };
    tx.attendanceSession.findMany.mockResolvedValue([closed]);
    tx.attendanceSession.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(where.status?.not === 'CLOSED' ? null : closed),
    );
    const res = await service.finish(coach, {
      date: TODAY,
      newSession: true,
      marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
    });
    // Its slot is taken by the closed session: the time attendance was taken.
    expect(res.sessions[0]).toMatchObject({ created: true, startTime: '17:30', present: 1 });
    expect(tx.attendanceSession.update.mock.calls.map((c: any[]) => c[0].where.id)).not.toContain(
      'closed',
    );
  });

  it('sent again with the same id returns the saved session and saves nothing', async () => {
    const sheetId = '00000000-0000-4000-8000-0000000003a1';
    tx.attendanceSession.findMany.mockResolvedValue([
      {
        id: 'saved',
        groupId: G_TODAY,
        groupName: 'U12',
        branchId: BRANCH,
        branch: { name: 'Nasr City' },
        startTime: '17:00',
        endTime: '19:00',
        records: [{ status: 'PRESENT' }, { status: 'ABSENT' }],
      },
    ]);
    const res = await service.finish(coach, {
      date: TODAY,
      newSession: true,
      sheetId,
      marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
    });
    expect(res).toMatchObject({
      sheetId,
      sessions: [{ sessionId: 'saved', present: 1, absent: 1 }],
    });
    expect(tx.attendanceSession.create).not.toHaveBeenCalled();
    expect(tx.attendanceSession.update).not.toHaveBeenCalled();
  });

  it('refuses a session already closed, even one closed automatically at its end', async () => {
    tx.attendanceSession.findFirst.mockResolvedValue({
      id: 'auto-closed',
      groupId: G_TODAY,
      startTime: '17:00',
      endTime: '19:00',
      status: 'CLOSED',
      closedByUserId: null,
    });
    await expect(
      service.finish(coach, {
        date: TODAY,
        marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
      }),
    ).rejects.toMatchObject({ response: { code: 'ATTENDANCE_CLOSED' } });
    expect(tx.attendanceSession.update).not.toHaveBeenCalled();
  });

  it("reuses today's session of the slot and keeps marks made on the sheet", async () => {
    tx.attendanceSession.findFirst.mockImplementation(({ where }: { where: { groupId: string } }) =>
      Promise.resolve(
        where.groupId === G_TODAY
          ? {
              id: 'existing',
              groupId: G_TODAY,
              startTime: '17:00',
              endTime: '19:00',
              status: 'SCHEDULED',
              closedByUserId: null,
            }
          : null,
      ),
    );
    records.push({
      id: 'old',
      sessionId: 'existing',
      playerId: P3,
      status: 'EXCUSED',
      version: 2,
      checkInTime: null,
    });
    const res = await service.finish(coach, {
      date: TODAY,
      marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
    });
    expect(res.sessions[0]).toMatchObject({
      sessionId: 'existing',
      created: false,
      excused: 1,
      absent: 1,
    });
    expect(records.find((r) => r.id === 'old')?.status).toBe('EXCUSED');
  });

  it('refuses another day, a player outside the group branch and a session closed by staff', async () => {
    await expect(
      service.finish(coach, {
        date: '2026-12-09',
        marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // P1 is not enrolled in the other branch, so he cannot be recorded in its group.
    await expect(
      service.finish(coach, {
        date: TODAY,
        marks: [{ playerId: P1, groupId: G_OTHER, status: 'PRESENT' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    tx.attendanceSession.findFirst.mockResolvedValue({
      id: 'closed',
      groupId: G_TODAY,
      startTime: '17:00',
      endTime: '19:00',
      status: 'CLOSED',
      closedByUserId: 'manager-1',
    });
    await expect(
      service.finish(coach, {
        date: TODAY,
        marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets a coach record a group of another branch (owner decision 2026-12-28) without opening its sheet', async () => {
    const res = await service.finish(coach, {
      date: TODAY,
      marks: [{ playerId: P4, groupId: G_OTHER, status: 'PRESENT' }],
    });
    expect(res.sessions).toEqual([
      expect.objectContaining({
        groupId: G_OTHER,
        branchName: 'Sheikh Zayed',
        present: 1,
        canOpenSheet: false,
      }),
    ]);
    const own = await service.finish(coach, {
      date: TODAY,
      marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
    });
    expect(own.sessions[0]).toMatchObject({ canOpenSheet: true, branchName: 'Nasr City' });
  });

  it('does not record absent a member of two groups who trained with his other group', async () => {
    const res = await service.finish(coach, {
      date: TODAY,
      marks: [
        { playerId: P1, groupId: G_TODAY, status: 'PRESENT' },
        // P3 is a U12 member too, but trained with U14 today.
        { playerId: P3, groupId: G_FREE, status: 'PRESENT' },
      ],
    });
    expect(res.sessions.find((s) => s.groupId === G_TODAY)).toMatchObject({
      present: 1,
      absent: 1,
    });
    expect(records.some((r) => r.playerId === P3 && r.sessionId === `session-${G_TODAY}`)).toBe(
      false,
    );
    expect(res.sessions.find((s) => s.groupId === G_FREE)).toMatchObject({ present: 1 });
  });

  it('counts attendance finished offline from the moment it was taken (2026-12-31)', async () => {
    // Taken at 23:30 in Cairo, sent at 01:00 the next day; the timetable session ended by itself meanwhile.
    vi.setSystemTime(new Date('2026-12-10T23:00:00Z'));
    tx.attendanceSession.findFirst.mockResolvedValue({
      id: 'ended',
      groupId: G_TODAY,
      startTime: '17:00',
      endTime: '19:00',
      status: 'CLOSED',
      closedByUserId: null,
    });
    const marks = [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' as const }];
    const res = await service.finish(coach, {
      date: TODAY,
      marks,
      takenAt: '2026-12-10T21:30:00.000Z',
    });
    expect(res).toMatchObject({ date: TODAY, sessions: [{ sessionId: 'ended', present: 1 }] });
    expect(records.find((r) => r.playerId === P1)!.checkInTime).toEqual(
      new Date('2026-12-10T21:30:00Z'),
    );

    // Without the time it was taken, yesterday is refused as before.
    await expect(service.finish(coach, { date: TODAY, marks })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    // A session someone finished stays final.
    tx.attendanceSession.findFirst.mockResolvedValue({
      id: 'closed',
      groupId: G_TODAY,
      startTime: '17:00',
      endTime: '19:00',
      status: 'CLOSED',
      closedByUserId: 'manager-1',
    });
    await expect(
      service.finish(coach, { date: TODAY, marks, takenAt: '2026-12-10T21:30:00.000Z' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses attendance finished offline on an earlier day more than 6 hours ago', async () => {
    vi.setSystemTime(new Date('2026-12-11T06:00:00Z'));
    await expect(
      service.finish(coach, {
        date: TODAY,
        marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
        takenAt: '2026-12-10T17:00:00.000Z',
      }),
    ).rejects.toMatchObject({ response: { code: 'OFFLINE_ATTENDANCE_TOO_LATE' } });
  });

  it('refuses an inactive or unknown group', async () => {
    tx.trainingGroup.findMany.mockResolvedValueOnce([]);
    await expect(
      service.finish(coach, {
        date: TODAY,
        marks: [{ playerId: P1, groupId: G_TODAY, status: 'PRESENT' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('QuickAttendanceService.addPlayer', () => {
  it('registers through the regular registration, then joins the chosen group', async () => {
    const tx = {
      trainingGroup: {
        findUnique: vi.fn().mockResolvedValue({
          id: G_TODAY,
          branchId: BRANCH,
          status: 'ACTIVE',
          sport: 'FOOTBALL',
          capacity: null,
          _count: { members: 3 },
        }),
      },
    };
    const prisma = { withTenantTransaction: vi.fn((_c, fn) => fn(tx)) } as unknown as PrismaService;
    const players = {
      createPlayer: vi
        .fn()
        .mockResolvedValue({ id: P4, firstName: 'Omar', lastName: 'Ali', photoUrl: null }),
    };
    const groupsService = { assignPlayer: vi.fn().mockResolvedValue({}) };
    const service = new QuickAttendanceService(
      prisma,
      { logEvent: vi.fn() } as unknown as AuditService,
      players as unknown as PlayersService,
      groupsService as unknown as GroupsService,
      {} as FinanceService,
      {} as SubscriptionSettingsService,
    );
    const res = await service.addPlayer(coach, {
      groupId: G_TODAY,
      firstName: 'Omar',
      lastName: 'Ali',
      gender: 'MALE',
      birthYear: 2014,
      guardianName: 'Ali Hassan Omar',
      guardianPhone: '01012345678',
    });
    expect(res).toEqual({
      id: P4,
      name: 'Omar Ali',
      photoUrl: null,
      branchIds: [BRANCH],
      groupIds: [G_TODAY],
      today: null,
    });
    const dto = players.createPlayer.mock.calls[0]![1];
    expect(dto).toMatchObject({
      initialBranchId: BRANCH,
      birthYear: 2014,
      emergencyContactPhone: '01012345678',
      primaryGuardian: { firstName: 'Ali', lastName: 'Hassan Omar', phone: '01012345678' },
    });
    // No sign-in accounts are ever created from this screen.
    expect(dto.playerAccount).toBeUndefined();
    // Academy-wide on this screen: the coach's branch pin is lifted for the registration and the group join.
    expect(players.createPlayer.mock.calls[0]![0]).not.toHaveProperty('branchId');
    expect(groupsService.assignPlayer).toHaveBeenCalledWith(
      expect.not.objectContaining({ branchId: expect.anything() }),
      G_TODAY,
      { playerId: P4 },
    );
  });

  it('checks the group before creating anyone (full group)', async () => {
    const full = {
      trainingGroup: {
        findUnique: vi.fn().mockResolvedValue({
          id: G_TODAY,
          branchId: BRANCH,
          status: 'ACTIVE',
          sport: 'FOOTBALL',
          capacity: 3,
          _count: { members: 3 },
        }),
      },
    };
    const players = { createPlayer: vi.fn() };
    const service = new QuickAttendanceService(
      { withTenantTransaction: vi.fn((_c, fn) => fn(full)) } as unknown as PrismaService,
      { logEvent: vi.fn() } as unknown as AuditService,
      players as unknown as PlayersService,
      { assignPlayer: vi.fn() } as unknown as GroupsService,
      {} as FinanceService,
      {} as SubscriptionSettingsService,
    );
    const dto = {
      groupId: G_TODAY,
      firstName: 'Omar',
      lastName: 'Ali',
      gender: 'MALE' as const,
      guardianName: 'Ali Hassan',
      guardianPhone: '01012345678',
    };
    await expect(service.addPlayer(coach, dto)).rejects.toBeInstanceOf(BadRequestException);
    expect(players.createPlayer).not.toHaveBeenCalled();
  });
});

describe('allocatePayment (owner decision 2026-12-29)', () => {
  it('settles the oldest debt first', () => {
    const unpaid = [
      { id: 'old', outstanding: 100 },
      { id: 'new', outstanding: 200 },
    ];
    expect(allocatePayment(150, unpaid)).toEqual([
      { subscriptionId: 'old', amount: 100 },
      { subscriptionId: 'new', amount: 50 },
    ]);
    expect(allocatePayment(100, unpaid)).toEqual([{ subscriptionId: 'old', amount: 100 }]);
  });
});

describe('QuickAttendanceService.recordPayment (owner decision 2026-12-29)', () => {
  const KEY = '00000000-0000-4000-8000-000000000361';
  const as = (role: TenantContext['role'], extra: Partial<TenantContext> = {}): TenantContext => ({
    tenantId: TENANT,
    actorUserId: COACH,
    role,
    locale: 'ar',
    ...extra,
  });
  const UNIFIED = {
    id: 'unified',
    name: 'Unified',
    billingPeriod: 'MONTHLY',
    feeAmount: 200,
    isDefault: true,
    createdAt: new Date('2026-01-01'),
  };
  /** A monthly subscription of 200 whose period ends after "now". */
  const sub = (id: string, start: string, outstanding: number) => ({
    id,
    playerId: P1,
    planId: null,
    plan: null,
    status: outstanding === 200 ? 'OVERDUE' : 'PARTIAL',
    startDate: new Date(start),
    dueDate: new Date(start),
    renewalDate: null,
    feeAmount: 200,
    discountAmount: 0,
    paidAmount: 200 - outstanding,
    outstandingBalance: outstanding,
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const setup = () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo' }) },
      academyFinancialTransaction: {
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([{ playerId: P1, _sum: { amount: 150 } }]),
      },
      playerEnrollment: { findMany: vi.fn().mockResolvedValue([{ branchId: BRANCH }]) },
      attendanceSession: { findFirst: vi.fn().mockResolvedValue(null) },
      playerSubscription: {
        findMany: vi
          .fn()
          .mockResolvedValue([sub('old', '2026-11-01', 100), sub('new', '2026-12-01', 200)]),
        create: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      player: { findFirst: vi.fn().mockResolvedValue({ id: P1 }) },
      playerSubscriptionPlan: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
    };
    const finance = {
      recordPaymentInTx: vi.fn((_tx, _ctx, dto) =>
        Promise.resolve({ item: { receiptNumber: `REC-${dto.subscriptionId}` }, receipt: null }),
      ),
      dispatchReceipt: vi.fn(),
    };
    const prisma = {
      withTenantTransaction: vi.fn((_c, fn) => fn(tx)),
    } as unknown as PrismaService;
    const audit = { logEvent: vi.fn() } as unknown as AuditService;
    const service = new QuickAttendanceService(
      prisma,
      audit,
      {} as PlayersService,
      {} as GroupsService,
      finance as unknown as FinanceService,
      new SubscriptionSettingsService(prisma, audit),
    );
    return { tx, finance, service };
  };
  const dto = { playerId: P1, amount: 150, idempotencyKey: KEY };

  it('the admin records it: oldest debt first, explicit subscriptions, the player branch', async () => {
    const { finance, service } = setup();
    const res = await service.recordPayment(as('MANAGER'), dto);
    expect(finance.recordPaymentInTx.mock.calls.map((c) => c[2])).toEqual([
      expect.objectContaining({ subscriptionId: 'old', amount: 100, branchId: BRANCH }),
      expect.objectContaining({ subscriptionId: 'new', amount: 50, paymentMethod: 'CASH' }),
    ]);
    expect(finance.recordPaymentInTx.mock.calls[0]).toContainEqual({ idempotencyKey: KEY });
    expect(res).toMatchObject({
      receiptNumbers: ['REC-old', 'REC-new'],
      // The mocked rows do not change: 300 owed over two months, 100 of them already paid.
      money: {
        outstanding: 300,
        paidToday: 150,
        subscription: {
          feeAmount: 200,
          unpaidCount: 2,
          partlyPaid: 100,
          unpaidSince: '2026-11-01',
          nextDueDate: '2027-01-01',
        },
      },
    });
  });

  it('refuses a coach and platform staff', async () => {
    const { finance, service } = setup();
    await expect(service.recordPayment(coach, dto)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.recordPayment(as('MANAGER', { platformView: true }), dto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(finance.recordPaymentInTx).not.toHaveBeenCalled();
  });

  it('a repeated key records nothing twice', async () => {
    const { tx, finance, service } = setup();
    tx.academyFinancialTransaction.findMany.mockResolvedValue([
      { receiptNumber: 'REC-1', playerId: P1 },
    ]);
    const res = await service.recordPayment(as('OWNER'), dto);
    expect(res.receiptNumbers).toEqual(['REC-1']);
    expect(finance.recordPaymentInTx).not.toHaveBeenCalled();
  });

  it('counts a payment made after finishing in that session, unless its cashier is closed', async () => {
    const { tx, finance, service } = setup();
    const paid = { ...dto, sessionId: '00000000-0000-4000-8000-0000000003b1' };
    // Not recorded in that session.
    await expect(service.recordPayment(as('OWNER'), paid)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    tx.attendanceSession.findFirst.mockResolvedValue({ id: paid.sessionId, cashierClosing: null });
    await service.recordPayment(as('OWNER'), paid);
    expect(finance.recordPaymentInTx.mock.calls[0]![2]).toMatchObject({
      sessionId: paid.sessionId,
    });
    tx.attendanceSession.findFirst.mockResolvedValue({
      id: paid.sessionId,
      cashierClosing: { id: 'c' },
    });
    finance.recordPaymentInTx.mockClear();
    await service.recordPayment(as('OWNER'), paid);
    expect(finance.recordPaymentInTx.mock.calls[0]![2].sessionId).toBeUndefined();
  });

  it('refuses a branch the player is not enrolled in', async () => {
    const { service } = setup();
    await expect(
      service.recordPayment(as('OWNER'), { ...dto, branchId: OTHER_BRANCH }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('takes nothing above what he owes, nor before he has a subscription (2026-12-30)', async () => {
    const { tx, finance, service } = setup();
    await expect(
      service.recordPayment(as('OWNER'), { ...dto, amount: 300.01 }),
    ).rejects.toMatchObject({ response: { details: { outstanding: 300 } } });
    tx.playerSubscription.findMany.mockResolvedValue([sub('paid', '2026-12-01', 0)]);
    await expect(service.recordPayment(as('OWNER'), dto)).rejects.toMatchObject({
      response: { details: { outstanding: 0 } },
    });
    tx.playerSubscription.findMany.mockResolvedValue([]);
    await expect(service.recordPayment(as('OWNER'), dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(finance.recordPaymentInTx).not.toHaveBeenCalled();
  });

  it('a player at his first training pays the unified subscription, which starts today', async () => {
    const { tx, finance, service } = setup();
    tx.playerSubscriptionPlan.findMany.mockResolvedValue([UNIFIED]);
    tx.playerSubscriptionPlan.findFirst.mockResolvedValue(UNIFIED);
    tx.playerSubscription.findMany.mockResolvedValue([]);
    tx.playerSubscription.create.mockImplementation(({ data }) => {
      tx.playerSubscription.findMany.mockResolvedValue([{ ...sub('first', '', 200), ...data }]);
      return Promise.resolve({});
    });
    await service.recordPayment(as('MANAGER'), dto);
    expect(tx.playerSubscription.create.mock.calls[0]![0].data).toMatchObject({
      planId: 'unified',
      feeAmount: 200,
    });
    expect(finance.recordPaymentInTx.mock.calls[0]![2]).toMatchObject({
      subscriptionId: 'first',
      amount: 150,
    });
  });

  it('sets a subscription for the owner and the admins only', async () => {
    const { tx, service } = setup();
    const fee = { playerId: P1, feeAmount: 250 };
    await expect(service.setSubscription(coach, fee)).rejects.toBeInstanceOf(ForbiddenException);

    tx.playerSubscription.findMany.mockResolvedValue([]);
    tx.attendanceSession.findFirst.mockResolvedValue({ sessionDate: new Date('2026-11-20') });
    const res = await service.setSubscription(as('MANAGER'), fee);
    expect(res.startDate).toBe('2026-11-20');
    expect(tx.playerSubscription.create.mock.calls[0]![0].data).toMatchObject({
      startDate: new Date('2026-11-20'),
      outstandingBalance: 250,
      status: 'OVERDUE',
    });
  });
});
