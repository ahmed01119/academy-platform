import { Inject, Injectable } from '@nestjs/common';
import type { PlatformDashboard, PlatformDashboardAcademy } from '@academy/shared';
import { PrismaService } from '../database/prisma.service';
import { todayIn } from '../attendance/attendance-window';

type CountRow = { tenantId: string; _count: { _all: number } };

/**
 * The platform owner's dashboard (owner decision 2026-11-28): every academy with its people, requests and recent
 * attendance, plus platform totals and today's attendance. Read-only; runs under the platform-admin database context
 * (row-level security admits platform staff on every table it reads).
 */
@Injectable()
export class PlatformDashboardService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getDashboard(actorUserId: string): Promise<PlatformDashboard> {
    return this.prisma.withPlatformAdminTransaction({ actorUserId }, async (tx) => {
      const today = todayIn('Africa/Cairo');
      const todayDate = new Date(`${today}T00:00:00Z`);
      const weekAgo = new Date(todayDate.getTime() - 6 * 24 * 60 * 60 * 1000);

      const [
        tenants,
        memberships,
        players,
        guardians,
        branches,
        groups,
        joinRequests,
        applications,
        pendingApplications,
        todayRecords,
        todaySessions,
        weekSessions,
        weekRecords,
      ] = await Promise.all([
        tx.tenant.findMany({
          select: {
            id: true,
            name: true,
            status: true,
            subscription: { select: { planCode: true } },
          },
          orderBy: { name: 'asc' },
        }),
        tx.tenantMembership.groupBy({
          by: ['tenantId', 'role'],
          where: { status: 'ACTIVE' },
          _count: { _all: true },
        }),
        tx.player.groupBy({
          by: ['tenantId'],
          where: { status: 'ACTIVE' },
          _count: { _all: true },
        }),
        tx.guardian.groupBy({ by: ['tenantId'], _count: { _all: true } }),
        tx.branch.groupBy({
          by: ['tenantId'],
          where: { status: 'ACTIVE' },
          _count: { _all: true },
        }),
        tx.trainingGroup.groupBy({
          by: ['tenantId'],
          where: { status: 'ACTIVE' },
          _count: { _all: true },
        }),
        tx.playerRegistrationRequest.groupBy({
          by: ['tenantId'],
          where: { status: { in: ['PENDING_REVIEW', 'MORE_INFO_REQUESTED'] } },
          _count: { _all: true },
        }),
        tx.academyApplication.findMany({
          select: { id: true, academyName: true, status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        tx.academyApplication.count({
          where: { status: { in: ['PENDING_REVIEW', 'MORE_INFO_REQUESTED'] } },
        }),
        tx.attendanceRecord.groupBy({
          by: ['status'],
          where: { session: { sessionDate: todayDate } },
          _count: { _all: true },
        }),
        tx.attendanceSession.count({ where: { sessionDate: todayDate } }),
        tx.attendanceSession.groupBy({
          by: ['tenantId'],
          where: { sessionDate: { gte: weekAgo, lte: todayDate } },
          _count: { _all: true },
        }),
        tx.attendanceRecord.groupBy({
          by: ['tenantId', 'status'],
          where: { session: { sessionDate: { gte: weekAgo, lte: todayDate } } },
          _count: { _all: true },
        }),
      ]);

      // Looked up by academy: searching the rows again for each academy grew with the square of their number.
      const byTenant = (rows: CountRow[]) =>
        new Map(rows.map((r) => [r.tenantId, r._count._all] as const));
      const playerCounts = byTenant(players);
      const guardianCounts = byTenant(guardians);
      const branchCounts = byTenant(branches);
      const groupCounts = byTenant(groups);
      const joinRequestCounts = byTenant(joinRequests);
      const weekSessionCounts = byTenant(weekSessions);
      const roleCounts = new Map<string, number>(
        memberships.map((m) => [`${m.tenantId}|${m.role}`, m._count._all] as const),
      );
      const roleCount = (tenantId: string, role: string) =>
        roleCounts.get(`${tenantId}|${role}`) ?? 0;
      const weekByTenant = new Map<string, typeof weekRecords>();
      for (const r of weekRecords) {
        const own = weekByTenant.get(r.tenantId);
        if (own) own.push(r);
        else weekByTenant.set(r.tenantId, [r]);
      }

      const academies: PlatformDashboardAcademy[] = tenants.map((t) => {
        const week = weekByTenant.get(t.id) ?? [];
        const attended = week
          .filter((r) => r.status === 'PRESENT' || r.status === 'LATE')
          .reduce((n, r) => n + r._count._all, 0);
        const marked = week
          .filter((r) => r.status !== 'UNMARKED')
          .reduce((n, r) => n + r._count._all, 0);
        return {
          id: t.id,
          name: t.name,
          status: t.status,
          planCode: t.subscription?.planCode ?? null,
          branches: branchCounts.get(t.id) ?? 0,
          groups: groupCounts.get(t.id) ?? 0,
          owners: roleCount(t.id, 'OWNER'),
          managers: roleCount(t.id, 'MANAGER'),
          coaches: roleCount(t.id, 'COACH'),
          players: playerCounts.get(t.id) ?? 0,
          guardians: guardianCounts.get(t.id) ?? 0,
          pendingJoinRequests: joinRequestCounts.get(t.id) ?? 0,
          sessionsLast7Days: weekSessionCounts.get(t.id) ?? 0,
          attendanceRateLast7Days: marked > 0 ? Math.round((attended / marked) * 100) : null,
        };
      });

      const sum = (key: keyof PlatformDashboardAcademy) =>
        academies.reduce((n, a) => n + (a[key] as number), 0);
      const todayCount = (status: string) =>
        todayRecords.find((r) => r.status === status)?._count._all ?? 0;

      return {
        generatedAt: new Date().toISOString(),
        totals: {
          academies: tenants.length,
          activeAcademies: tenants.filter((t) => t.status === 'ACTIVE').length,
          suspendedAcademies: tenants.filter((t) => t.status === 'SUSPENDED').length,
          owners: sum('owners'),
          managers: sum('managers'),
          coaches: sum('coaches'),
          players: sum('players'),
          guardians: sum('guardians'),
          pendingApplications,
          pendingJoinRequests: sum('pendingJoinRequests'),
        },
        today: {
          sessions: todaySessions,
          present: todayCount('PRESENT'),
          late: todayCount('LATE'),
          absent: todayCount('ABSENT'),
          excused: todayCount('EXCUSED'),
          unmarked: todayCount('UNMARKED'),
        },
        academies,
        latestApplications: applications.map((a) => ({
          id: a.id,
          academyName: a.academyName,
          status: a.status,
          createdAt: a.createdAt.toISOString(),
        })),
      };
    });
  }
}
