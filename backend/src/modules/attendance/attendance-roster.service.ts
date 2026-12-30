import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import {
  ErrorCode,
  type AttendanceSheet,
  type AttendanceStatus,
  type SessionQuery,
  type SessionSection,
  type SessionSummary,
  type TenantContext,
} from '@academy/shared';
import { coachSessionWhere, isCoachContext } from '../../common/coach-scope';
import { money } from '../../common/money';
import { canRecordQuickPayments } from './quick-attendance.service';
import { attendanceWindow, attendanceWindowState, closeEndedSessions } from './attendance-window';

type SectionRow = {
  id: string;
  groupId: string | null;
  groupName: string;
  branchId: string;
  branch: { name: string };
  startTime: string;
  endTime: string;
  status: SessionSection['status'];
  records: Array<{ status: AttendanceStatus }>;
};

/** One group of a session with its counts. */
function toSection(s: SectionRow): SessionSection {
  const count = (status: AttendanceStatus) => s.records.filter((r) => r.status === status).length;
  return {
    sessionId: s.id,
    groupId: s.groupId,
    groupName: s.groupName,
    branchId: s.branchId,
    branchName: s.branch.name,
    startTime: s.startTime,
    endTime: s.endTime,
    status: s.status,
    totalExpected: s.records.length,
    totalPresent: count('PRESENT'),
    totalLate: count('LATE'),
    totalAbsent: count('ABSENT'),
    totalExcused: count('EXCUSED'),
    totalUnmarked: count('UNMARKED'),
  };
}

const bySection = (a: SectionRow, b: SectionRow) =>
  a.branch.name.localeCompare(b.branch.name) ||
  a.startTime.localeCompare(b.startTime) ||
  a.groupName.localeCompare(b.groupName);

@Injectable()
export class AttendanceRosterService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * Lists sessions in the academy with summary metrics. Groups finished together in quick attendance are one session
   * (one item with `sections`, owner decision 2026-12-29), counted and paged as one.
   */
  async listSessions(
    tenantContext: TenantContext,
    query?: SessionQuery,
  ): Promise<{
    items: SessionSummary[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const effectiveBranchId = tenantContext.branchId || query?.branchId;

    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantContext.tenantId },
          select: { timezone: true },
        });
        await closeEndedSessions(tx, tenantContext.tenantId, tenant?.timezone);
        const now = new Date();

        const whereClause = {
          tenantId: tenantContext.tenantId,
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
          ...(query?.groupId ? { groupId: query.groupId } : {}),
          ...(query?.coachUserId ? { coachUserId: query.coachUserId } : {}),
          ...(isCoachContext(tenantContext) ? coachSessionWhere(tenantContext.actorUserId) : {}),
          ...(query?.status ? { status: query.status } : {}),
          ...(query?.dateFrom || query?.dateTo
            ? {
                sessionDate: {
                  ...(query?.dateFrom ? { gte: new Date(`${query.dateFrom}T00:00:00.000Z`) } : {}),
                  ...(query?.dateTo ? { lte: new Date(`${query.dateTo}T23:59:59.999Z`) } : {}),
                },
              }
            : {}),
        };

        const page = query?.page || 1;
        const limit = query?.limit || 20;
        const skip = (page - 1) * limit;

        const [allSheets, sheets] = await Promise.all([
          tx.attendanceSession.groupBy({ by: ['sheetId'], where: whereClause }),
          tx.attendanceSession.groupBy({
            by: ['sheetId'],
            where: whereClause,
            _max: { sessionDate: true },
            _min: { startTime: true },
            orderBy: [
              { _max: { sessionDate: 'desc' } },
              { _min: { startTime: 'asc' } },
              { sheetId: 'asc' },
            ],
            skip,
            take: limit,
          }),
        ]);
        const total = allSheets.length;

        const sessions = await tx.attendanceSession.findMany({
          where: { ...whereClause, sheetId: { in: sheets.map((s) => s.sheetId) } },
          select: {
            id: true,
            tenantId: true,
            sheetId: true,
            branchId: true,
            groupId: true,
            groupName: true,
            coachUserId: true,
            sport: true,
            sessionDate: true,
            startTime: true,
            endTime: true,
            status: true,
            qrCodeSecret: true,
            qrCodeExpiresAt: true,
            closedAt: true,
            createdAt: true,
            branch: { select: { name: true } },
            coachUser: { select: { name: true } },
            records: {
              select: { status: true },
            },
          },
        });
        const rowsOfSheet = new Map<string, typeof sessions>();
        for (const s of sessions) {
          rowsOfSheet.set(s.sheetId, [...(rowsOfSheet.get(s.sheetId) ?? []), s]);
        }

        const items: SessionSummary[] = sheets.flatMap(({ sheetId }) => {
          const rows = (rowsOfSheet.get(sheetId) ?? []).sort(bySection);
          const s = rows[0];
          if (!s) return [];
          const sections = rows.map(toSection);
          const sum = (pick: (x: SessionSection) => number) =>
            sections.reduce((n, x) => n + pick(x), 0);
          const distinct = (names: Array<string | null | undefined>) =>
            [...new Set(names.filter((n): n is string => Boolean(n)))].join(', ');
          const startTime = sections.map((x) => x.startTime).sort()[0]!;
          const endTime = sections
            .map((x) => x.endTime)
            .sort()
            .at(-1)!;

          const hasActiveQr = Boolean(
            s.qrCodeSecret && s.qrCodeExpiresAt && new Date(s.qrCodeExpiresAt) > new Date(),
          );
          const window = attendanceWindow(s.sessionDate, startTime, endTime, tenant?.timezone);

          return [
            {
              id: s.id,
              tenantId: s.tenantId,
              sheetId,
              sections,
              branchId: s.branchId,
              branchName: distinct(rows.map((x) => x.branch.name)),
              groupId: s.groupId,
              groupName: distinct(rows.map((x) => x.groupName)),
              coachUserId: s.coachUserId,
              coachName: distinct(rows.map((x) => x.coachUser?.name)) || null,
              sport: s.sport,
              sessionDate: s.sessionDate.toISOString().slice(0, 10),
              startTime,
              endTime,
              status: s.status,
              totalExpected: sum((x) => x.totalExpected),
              totalPresent: sum((x) => x.totalPresent),
              totalLate: sum((x) => x.totalLate),
              totalAbsent: sum((x) => x.totalAbsent),
              totalExcused: sum((x) => x.totalExcused),
              totalUnmarked: sum((x) => x.totalUnmarked),
              hasActiveQr,
              closedAt: s.closedAt ? s.closedAt.toISOString() : null,
              createdAt: s.createdAt.toISOString(),
              attendanceOpensAt: window.opensAt.toISOString(),
              attendanceClosesAt: window.closesAt.toISOString(),
              attendanceWindow:
                s.status === 'CLOSED' ? 'ENDED' : attendanceWindowState(window, now),
            },
          ];
        });

        return {
          items,
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        };
      },
    );
  }

  /**
   * One session with its players split into sections by group. A coach gets only the sections he may see (his groups,
   * his branch), like the session list and the group sheets; no money is included.
   */
  async getSheet(tenantContext: TenantContext, sheetId: string): Promise<AttendanceSheet> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const rows = await tx.attendanceSession.findMany({
          where: {
            tenantId: tenantContext.tenantId,
            sheetId,
            ...(tenantContext.branchId ? { branchId: tenantContext.branchId } : {}),
            ...(isCoachContext(tenantContext) ? coachSessionWhere(tenantContext.actorUserId) : {}),
          },
          include: {
            branch: { select: { name: true } },
            records: { select: { playerId: true, status: true, checkInTime: true } },
          },
        });
        const first = rows[0];
        if (!first) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Attendance session not found',
          });
        }
        const players = await tx.player.findMany({
          where: {
            tenantId: tenantContext.tenantId,
            id: { in: [...new Set(rows.flatMap((s) => s.records.map((r) => r.playerId)))] },
          },
          select: { id: true, firstName: true, lastName: true, photoUrl: true },
        });
        // Payments of the session, only for those who record them (owner, admin); never sent to a coach.
        const payments = canRecordQuickPayments(tenantContext)
          ? await tx.academyFinancialTransaction.findMany({
              where: {
                tenantId: tenantContext.tenantId,
                sessionId: { in: rows.map((s) => s.id) },
                status: 'COMPLETED',
                type: { in: ['MEMBERSHIP_FEE', 'REGISTRATION_FEE'] },
              },
              select: { sessionId: true, playerId: true, amount: true, paymentMethod: true },
            })
          : null;
        const sum = (items: NonNullable<typeof payments>) =>
          money(items.reduce((n, t) => n + money(t.amount), 0));
        const playerOf = new Map(players.map((p) => [p.id, p]));
        const times = rows.map((s) => s.endTime).sort();
        return {
          sheetId,
          sessionDate: first.sessionDate.toISOString().slice(0, 10),
          startTime: rows.map((s) => s.startTime).sort()[0]!,
          endTime: times[times.length - 1]!,
          sections: rows.sort(bySection).map((s) => ({
            ...toSection(s),
            players: s.records
              .map((r) => {
                const p = playerOf.get(r.playerId);
                return {
                  playerId: r.playerId,
                  name: p ? `${p.firstName} ${p.lastName}`.trim() : '',
                  photoUrl: p?.photoUrl ?? null,
                  status: r.status,
                  checkInTime: r.checkInTime ? r.checkInTime.toISOString() : null,
                  ...(payments
                    ? {
                        paid: sum(
                          payments.filter((t) => t.sessionId === s.id && t.playerId === r.playerId),
                        ),
                      }
                    : {}),
                };
              })
              .sort((a, b) => a.name.localeCompare(b.name)),
          })),
          ...(payments
            ? {
                collected: {
                  cash: sum(payments.filter((t) => t.paymentMethod === 'CASH')),
                  electronic: sum(payments.filter((t) => t.paymentMethod !== 'CASH')),
                },
              }
            : {}),
        };
      },
    );
  }
}
