import { Inject, Injectable } from '@nestjs/common';
import {
  AT_RISK_ABSENCES,
  AT_RISK_UNPAID_DAYS,
  type AtRiskPlayer,
  type AtRiskPlayersQuery,
  type AtRiskPlayersResponse,
  type TenantContext,
} from '@academy/shared';
import { money } from '../../common/money';
import { PrismaService } from '../database/prisma.service';
import { canRecordQuickPayments } from '../attendance/quick-attendance.service';
import { todayIn } from '../attendance/attendance-window';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back absences are read: an older streak says nothing about today. */
const LOOKBACK_DAYS = 90;

const dateOf = (s: string) => new Date(`${s}T00:00:00Z`);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

interface AbsenceStreak {
  player_id: string;
  absences: number;
  last_trained_on: Date | null;
}

/** The players in most danger first: both reasons, then more absences, then the longest unpaid. */
export function byRisk(a: AtRiskPlayer, b: AtRiskPlayer): number {
  const reasons = (p: AtRiskPlayer) => (p.absencesInRow > 0 ? 1 : 0) + (p.unpaid ? 1 : 0);
  return (
    reasons(b) - reasons(a) ||
    b.absencesInRow - a.absencesInRow ||
    (b.unpaid?.days ?? 0) - (a.unpaid?.days ?? 0) ||
    a.name.localeCompare(b.name)
  );
}

/**
 * Who may leave the academy (owner request 2026-12-31): active players who missed their last trainings in a row or
 * whose subscription has been unpaid for long, with whom to call. Read with `reports.read`; the money only for those
 * who record payments (owner, admin), never platform staff.
 */
@Injectable()
export class AtRiskPlayersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(
    tenantContext: TenantContext,
    query: AtRiskPlayersQuery,
  ): Promise<AtRiskPlayersResponse> {
    const { tenantId } = tenantContext;
    const branchId = tenantContext.branchId ?? query.branchId;
    return this.prisma.withTenantTransaction(
      { tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { timezone: true },
        });
        const today = dateOf(todayIn(tenant?.timezone));
        const since = dayOf(new Date(today.getTime() - LOOKBACK_DAYS * DAY_MS));
        const unpaidBefore = new Date(today.getTime() - AT_RISK_UNPAID_DAYS * DAY_MS);

        // Excused absences neither count nor break a streak. A player who never trained counts all his absences.
        const [streaks, unpaid] = await Promise.all([
          tx.$queryRaw<AbsenceStreak[]>`
            WITH marks AS (
              SELECT r.player_id, r.status::text AS status, s.session_date,
                     s.session_date + s.start_time::time AS held_at
              FROM attendance_records r
              JOIN attendance_sessions s ON s.tenant_id = r.tenant_id AND s.id = r.session_id
              WHERE r.tenant_id = ${tenantId}::uuid
                AND s.session_date >= ${since}::date
                AND r.status IN ('PRESENT', 'LATE', 'ABSENT')
            ), trained AS (
              SELECT player_id, MAX(held_at) AS held_at, MAX(session_date) AS session_date
              FROM marks WHERE status <> 'ABSENT' GROUP BY player_id
            )
            SELECT m.player_id, COUNT(*)::int AS absences, MAX(t.session_date) AS last_trained_on
            FROM marks m LEFT JOIN trained t ON t.player_id = m.player_id
            WHERE m.status = 'ABSENT' AND (t.held_at IS NULL OR m.held_at > t.held_at)
            GROUP BY m.player_id
            HAVING COUNT(*) >= ${AT_RISK_ABSENCES}`,
          canRecordQuickPayments(tenantContext)
            ? tx.playerSubscription.groupBy({
                by: ['playerId'],
                where: { tenantId, outstandingBalance: { gt: 0 } },
                _sum: { outstandingBalance: true },
                _min: { startDate: true },
              })
            : [],
        ]);

        const streakOf = new Map(streaks.map((s) => [s.player_id, s]));
        const unpaidOf = new Map(
          unpaid
            .filter((u) => u._min.startDate && u._min.startDate <= unpaidBefore)
            .map((u) => [
              u.playerId,
              {
                amount: money(u._sum.outstandingBalance),
                since: dayOf(u._min.startDate!),
                days: Math.round((today.getTime() - u._min.startDate!.getTime()) / DAY_MS),
              },
            ]),
        );
        const ids = [...new Set([...streakOf.keys(), ...unpaidOf.keys()])];
        if (ids.length === 0) return { players: [] };

        const enrolled = { status: 'ACTIVE' as const, ...(branchId ? { branchId } : {}) };
        const players = await tx.player.findMany({
          where: { tenantId, status: 'ACTIVE', id: { in: ids }, enrollments: { some: enrolled } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            emergencyContactName: true,
            emergencyContactPhone: true,
            guardians: {
              select: { firstName: true, lastName: true, phone: true },
              orderBy: { isPrimary: 'desc' },
              take: 1,
            },
            enrollments: { where: enrolled, select: { branch: { select: { name: true } } } },
          },
        });
        return {
          players: players
            .map((p): AtRiskPlayer => {
              const streak = streakOf.get(p.id);
              const guardian = p.guardians[0];
              return {
                playerId: p.id,
                name: `${p.firstName} ${p.lastName}`.trim(),
                branches: [...new Set(p.enrollments.map((e) => e.branch.name))],
                contactName: guardian
                  ? `${guardian.firstName} ${guardian.lastName}`.trim()
                  : p.emergencyContactName || null,
                contactPhone: guardian?.phone || p.emergencyContactPhone || null,
                absencesInRow: streak?.absences ?? 0,
                lastTrainedOn: streak?.last_trained_on ? dayOf(streak.last_trained_on) : null,
                unpaid: unpaidOf.get(p.id) ?? null,
              };
            })
            .sort(byRisk),
        };
      },
    );
  }
}
