import { describe, expect, it, vi } from 'vitest';
import { PlatformDashboardService } from './platform-dashboard.service';
import type { PrismaService } from '../database/prisma.service';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b1';
const c = (tenantId: string, n: number, extra: Record<string, unknown> = {}) => ({
  tenantId,
  ...extra,
  _count: { _all: n },
});

describe('PlatformDashboardService (owner decision 2026-11-28)', () => {
  it('sums every academy and computes the 7-day attendance rate', async () => {
    const tx = {
      tenant: {
        findMany: vi.fn().mockResolvedValue([
          { id: A, name: 'Alpha', status: 'ACTIVE', subscription: { planCode: 'PRO' } },
          { id: B, name: 'Beta', status: 'SUSPENDED', subscription: null },
        ]),
      },
      tenantMembership: {
        groupBy: vi
          .fn()
          .mockResolvedValue([
            c(A, 1, { role: 'OWNER' }),
            c(A, 2, { role: 'MANAGER' }),
            c(A, 3, { role: 'COACH' }),
            c(B, 1, { role: 'OWNER' }),
          ]),
      },
      player: { groupBy: vi.fn().mockResolvedValue([c(A, 20), c(B, 5)]) },
      guardian: { groupBy: vi.fn().mockResolvedValue([c(A, 15)]) },
      branch: { groupBy: vi.fn().mockResolvedValue([c(A, 2), c(B, 1)]) },
      trainingGroup: { groupBy: vi.fn().mockResolvedValue([c(A, 4)]) },
      playerRegistrationRequest: { groupBy: vi.fn().mockResolvedValue([c(A, 3)]) },
      academyApplication: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: 'app-1', academyName: 'Gamma', status: 'PENDING_REVIEW', createdAt: new Date() },
          ]),
        count: vi.fn().mockResolvedValue(1),
      },
      attendanceRecord: {
        groupBy: vi
          .fn()
          // today
          .mockResolvedValueOnce([
            { status: 'PRESENT', _count: { _all: 7 } },
            { status: 'ABSENT', _count: { _all: 1 } },
          ])
          // last 7 days, by academy
          .mockResolvedValueOnce([
            c(A, 6, { status: 'PRESENT' }),
            c(A, 2, { status: 'LATE' }),
            c(A, 2, { status: 'ABSENT' }),
            c(A, 5, { status: 'UNMARKED' }),
          ]),
      },
      attendanceSession: {
        count: vi.fn().mockResolvedValue(2),
        groupBy: vi.fn().mockResolvedValue([c(A, 3)]),
      },
    };
    const prisma = {
      withPlatformAdminTransaction: vi.fn(async (_o: unknown, fn: (t: unknown) => unknown) =>
        fn(tx),
      ),
    } as unknown as PrismaService;

    const result = await new PlatformDashboardService(prisma).getDashboard('admin-1');

    expect(result.totals).toMatchObject({
      academies: 2,
      activeAcademies: 1,
      suspendedAcademies: 1,
      owners: 2,
      managers: 2,
      coaches: 3,
      players: 25,
      guardians: 15,
      pendingApplications: 1,
      pendingJoinRequests: 3,
    });
    expect(result.today).toMatchObject({ sessions: 2, present: 7, absent: 1, late: 0 });
    const alpha = result.academies.find((a) => a.id === A)!;
    // 8 attended out of 10 marked (unmarked players are left out).
    expect(alpha).toMatchObject({
      planCode: 'PRO',
      groups: 4,
      sessionsLast7Days: 3,
      attendanceRateLast7Days: 80,
    });
    expect(result.academies.find((a) => a.id === B)!.attendanceRateLast7Days).toBeNull();
    expect(result.latestApplications).toHaveLength(1);
  });
});
