import { Inject, Injectable } from '@nestjs/common';
import type { AcademyReport, AcademyReportQuery, TenantContext } from '@academy/shared';
import type { TenantTransactionClient } from '@academy/database';
import { PrismaService } from '../database/prisma.service';
import { formatDay } from '../groups/group-calendar';
import { todayIn } from '../attendance/attendance-window';
import { buildAcademyReport, reportRange, type ReportInput } from './academy-report';

const day = (d: Date) => formatDay(d.getTime());
const dateOf = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * Academy reports per branch (owner decision 2026-11-28): a day, a week or a month of groups, sessions and attendance
 * compared with the period before. `reports.read` (owner, admin, platform staff).
 */
@Injectable()
export class ReportsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getAcademyReport(
    tenantContext: TenantContext,
    query: AcademyReportQuery,
  ): Promise<AcademyReport> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      (tx) =>
        this.buildReport(
          tx,
          tenantContext.tenantId,
          query,
          tenantContext.branchId ?? query.branchId,
        ),
    );
  }

  /** Builds the report inside an existing tenant transaction (also used by the weekly e-mail). */
  async buildReport(
    tx: TenantTransactionClient,
    tenantId: string,
    query: AcademyReportQuery,
    branchId?: string,
  ): Promise<AcademyReport> {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const to = query.date ?? todayIn(tenant?.timezone);
    const range = reportRange(query.period, to);
    const branchFilter = branchId ? { branchId } : {};
    const windowStart = dateOf(range.previousFrom);
    const windowEnd = dateOf(range.to);

    const [branches, groups, sessions, enrollments] = await Promise.all([
      tx.branch.findMany({
        where: { tenantId, status: 'ACTIVE', ...(branchId ? { id: branchId } : {}) },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      tx.trainingGroup.findMany({
        where: { tenantId, ...branchFilter },
        select: {
          id: true,
          name: true,
          branchId: true,
          status: true,
          createdAt: true,
          schedules: true,
          _count: { select: { members: { where: { status: 'ACTIVE' } } } },
        },
      }),
      tx.attendanceSession.findMany({
        where: { tenantId, ...branchFilter, sessionDate: { gte: windowStart, lte: windowEnd } },
        select: { id: true, branchId: true, groupId: true, sessionDate: true },
      }),
      tx.playerEnrollment.findMany({
        where: { tenantId, ...branchFilter, startDate: { lte: windowEnd } },
        select: { branchId: true, playerId: true, startDate: true, endDate: true, status: true },
      }),
    ]);

    const [records, changes] = await Promise.all([
      sessions.length
        ? tx.attendanceRecord.groupBy({
            by: ['sessionId', 'status'],
            where: { sessionId: { in: sessions.map((s) => s.id) } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      groups.length
        ? tx.scheduleException.findMany({
            where: {
              tenantId,
              groupId: { in: groups.map((g) => g.id) },
              OR: [
                { originalDate: { gte: windowStart, lte: windowEnd } },
                { sessionDate: { gte: windowStart, lte: windowEnd } },
              ],
            },
          })
        : Promise.resolve([]),
    ]);

    const input: ReportInput = {
      period: query.period,
      range,
      branches,
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        branchId: g.branchId,
        status: g.status,
        createdOn: day(g.createdAt),
        activeMemberCount: g._count.members,
        slots: g.schedules.map((s) => ({
          id: s.id,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          location: s.location,
          status: s.status as 'ACTIVE' | 'INACTIVE',
          createdOn: day(s.createdAt),
        })),
        changes: changes
          .filter((c) => c.groupId === g.id)
          .map((c) => ({
            id: c.id,
            kind: c.kind,
            scheduleId: c.scheduleId,
            originalDate: c.originalDate ? day(c.originalDate) : null,
            sessionDate: c.sessionDate ? day(c.sessionDate) : null,
            startTime: c.startTime,
            endTime: c.endTime,
            location: c.location,
            reason: c.reason,
          })),
      })),
      sessions: sessions.map((s) => {
        const counts: ReportInput['sessions'][number]['counts'] = {};
        for (const r of records) {
          if (r.sessionId === s.id) counts[r.status as keyof typeof counts] = r._count._all;
        }
        return { branchId: s.branchId, groupId: s.groupId, date: day(s.sessionDate), counts };
      }),
      enrollments: enrollments.map((e) => ({
        branchId: e.branchId,
        playerId: e.playerId,
        startDate: day(e.startDate),
        endDate: e.endDate ? day(e.endDate) : null,
        status: e.status,
      })),
    };
    return buildAcademyReport(input);
  }
}
