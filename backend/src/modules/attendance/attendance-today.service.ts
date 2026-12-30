import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  ErrorCode,
  type StartTimetableSessionRequest,
  type TenantContext,
  type TodaySession,
} from '@academy/shared';
import type { TenantTransactionClient } from '@academy/database';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { coachGroupWhere, coachSessionWhere, isCoachContext } from '../../common/coach-scope';
import {
  buildGroupCalendar,
  formatDay,
  TIMETABLE_CHANGE_SELECT,
  type TimetableChange,
  WEEKLY_SLOT_SELECT,
} from '../groups/group-calendar';
import {
  assertAttendanceWindowOpen,
  attendanceWindow,
  attendanceWindowState,
  closeEndedSessions,
  todayIn,
} from './attendance-window';

const TAKES_ATTENDANCE = new Set(['SCHEDULED', 'RESCHEDULED', 'EXTRA']);

/**
 * Today's sessions and the quick start of a timetable session (owner decision 2026-11-28). A group's fixed weekly
 * timetable (with its one-off changes) and the sessions created by hand are shown as one list; the attendance session
 * of a timetable occurrence is created the first time someone opens its attendance, inside its window, so the same
 * occurrence never gets two sessions.
 */
@Injectable()
export class AttendanceTodayService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async listToday(tenantContext: TenantContext): Promise<{ date: string; items: TodaySession[] }> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const timeZone = await this.timeZone(tx, tenantId);
        await closeEndedSessions(tx, tenantId, timeZone);
        const today = todayIn(timeZone);
        const day = new Date(`${today}T00:00:00Z`);
        const now = new Date();
        const coachId = isCoachContext(tenantContext) ? tenantContext.actorUserId : null;
        const branchFilter = tenantContext.branchId ? { branchId: tenantContext.branchId } : {};

        const [groups, sessions] = await Promise.all([
          tx.trainingGroup.findMany({
            where: {
              tenantId,
              status: 'ACTIVE',
              ...branchFilter,
              ...(coachId ? coachGroupWhere(coachId) : {}),
            },
            select: {
              id: true,
              name: true,
              branchId: true,
              branch: { select: { name: true } },
              schedules: { select: WEEKLY_SLOT_SELECT },
              _count: { select: { members: { where: { status: 'ACTIVE' } } } },
            },
          }),
          tx.attendanceSession.findMany({
            where: {
              tenantId,
              sessionDate: day,
              ...branchFilter,
              ...(coachId ? coachSessionWhere(coachId) : {}),
            },
            select: {
              id: true,
              groupId: true,
              groupName: true,
              branchId: true,
              sessionDate: true,
              startTime: true,
              endTime: true,
              status: true,
              branch: { select: { name: true } },
              records: { select: { status: true } },
            },
          }),
        ]);

        const changes = groups.length
          ? await tx.scheduleException.findMany({
              where: {
                tenantId,
                groupId: { in: groups.map((g) => g.id) },
                OR: [{ originalDate: day }, { sessionDate: day }],
              },
              select: TIMETABLE_CHANGE_SELECT,
            })
          : [];

        const items: TodaySession[] = [];
        const used = new Set<string>();
        for (const group of groups) {
          const groupChanges: TimetableChange[] = changes
            .filter((c) => c.groupId === group.id)
            .map((c) => ({
              id: c.id,
              kind: c.kind,
              scheduleId: c.scheduleId,
              originalDate: c.originalDate ? formatDay(c.originalDate.getTime()) : null,
              sessionDate: c.sessionDate ? formatDay(c.sessionDate.getTime()) : null,
              startTime: c.startTime,
              endTime: c.endTime,
              location: c.location,
              reason: c.reason,
            }));
          const occurrences = buildGroupCalendar(
            group.schedules.map((s) => ({ ...s, status: s.status as 'ACTIVE' | 'INACTIVE' })),
            groupChanges,
            today,
            today,
          ).filter((o) => TAKES_ATTENDANCE.has(o.status));

          for (const o of occurrences) {
            const session = sessions.find(
              (s) => s.groupId === group.id && s.startTime === o.startTime && !used.has(s.id),
            );
            if (session) used.add(session.id);
            const window = attendanceWindow(today, o.startTime, o.endTime, timeZone);
            items.push({
              key: session?.id ?? `${group.id}|${today}|${o.startTime}`,
              sessionId: session?.id ?? null,
              source: 'TIMETABLE',
              groupId: group.id,
              groupName: group.name,
              branchId: group.branchId,
              branchName: group.branch.name,
              date: today,
              startTime: o.startTime,
              endTime: o.endTime,
              location: o.location,
              timetableStatus: o.status as 'SCHEDULED' | 'RESCHEDULED' | 'EXTRA',
              attendanceOpensAt: window.opensAt.toISOString(),
              attendanceClosesAt: window.closesAt.toISOString(),
              attendanceWindow:
                session?.status === 'CLOSED' ? 'ENDED' : attendanceWindowState(window, now),
              totalExpected: session ? session.records.length : group._count.members,
              totalMarked: session
                ? session.records.filter((r) => r.status !== 'UNMARKED').length
                : 0,
            });
          }
        }

        for (const s of sessions) {
          if (used.has(s.id)) continue;
          const window = attendanceWindow(s.sessionDate, s.startTime, s.endTime, timeZone);
          items.push({
            key: s.id,
            sessionId: s.id,
            source: 'MANUAL',
            groupId: s.groupId,
            groupName: s.groupName,
            branchId: s.branchId,
            branchName: s.branch.name,
            date: today,
            startTime: s.startTime,
            endTime: s.endTime,
            location: null,
            timetableStatus: null,
            attendanceOpensAt: window.opensAt.toISOString(),
            attendanceClosesAt: window.closesAt.toISOString(),
            attendanceWindow: s.status === 'CLOSED' ? 'ENDED' : attendanceWindowState(window, now),
            totalExpected: s.records.length,
            totalMarked: s.records.filter((r) => r.status !== 'UNMARKED').length,
          });
        }

        items.sort(
          (a, b) =>
            a.startTime.localeCompare(b.startTime) || a.groupName.localeCompare(b.groupName),
        );
        return { date: today, items };
      },
    );
  }

  /**
   * Returns the attendance session of a timetable occurrence of today, creating it (with the group's active players as
   * the roster) the first time. Allowed only while the occurrence's attendance window is open.
   */
  async startTimetableSession(
    tenantContext: TenantContext,
    dto: StartTimetableSessionRequest,
  ): Promise<{ sessionId: string; created: boolean }> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const timeZone = await this.timeZone(tx, tenantId);
        const today = todayIn(timeZone);
        if (dto.date !== today) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Only a session of today can be opened',
          });
        }

        const group = await tx.trainingGroup.findUnique({
          where: { tenantId_id: { tenantId, id: dto.groupId } },
          include: {
            coaches: { select: { coachUserId: true, isHeadCoach: true } },
            schedules: true,
            members: { where: { status: 'ACTIVE' }, select: { playerId: true } },
          },
        });
        const isGroupCoach = Boolean(
          group?.coaches.some((c) => c.coachUserId === tenantContext.actorUserId),
        );
        if (
          !group ||
          group.status !== 'ACTIVE' ||
          (isCoachContext(tenantContext) && !isGroupCoach)
        ) {
          throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Group not found' });
        }
        if (tenantContext.branchId && group.branchId !== tenantContext.branchId) {
          throw new ForbiddenException({
            code: ErrorCode.FORBIDDEN,
            message: 'Access restricted to your assigned branch',
          });
        }

        const day = new Date(`${today}T00:00:00Z`);
        const changes = await tx.scheduleException.findMany({
          where: { tenantId, groupId: group.id, OR: [{ originalDate: day }, { sessionDate: day }] },
        });
        const occurrence = buildGroupCalendar(
          group.schedules.map((s) => ({ ...s, status: s.status as 'ACTIVE' | 'INACTIVE' })),
          changes.map((c) => ({
            id: c.id,
            kind: c.kind,
            scheduleId: c.scheduleId,
            originalDate: c.originalDate ? formatDay(c.originalDate.getTime()) : null,
            sessionDate: c.sessionDate ? formatDay(c.sessionDate.getTime()) : null,
            startTime: c.startTime,
            endTime: c.endTime,
            location: c.location,
            reason: c.reason,
          })),
          today,
          today,
        ).find((o) => o.startTime === dto.startTime && TAKES_ATTENDANCE.has(o.status));
        if (!occurrence) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'This group has no session at that time today',
          });
        }

        assertAttendanceWindowOpen(
          attendanceWindow(today, occurrence.startTime, occurrence.endTime, timeZone),
        );

        // One session per occurrence, even when two coaches open it at the same moment.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance|${tenantId}|${group.id}|${today}|${occurrence.startTime}`}))`;
        const existing = await tx.attendanceSession.findFirst({
          where: { tenantId, groupId: group.id, sessionDate: day, startTime: occurrence.startTime },
          select: { id: true },
        });
        if (existing) return { sessionId: existing.id, created: false };

        const headCoach =
          group.coaches.find((c) => c.isHeadCoach)?.coachUserId ?? group.coaches[0]?.coachUserId;
        const session = await tx.attendanceSession.create({
          data: {
            tenantId,
            branchId: group.branchId,
            groupId: group.id,
            coachUserId: isGroupCoach ? tenantContext.actorUserId : (headCoach ?? null),
            sport: group.sport,
            groupName: group.name,
            sessionDate: day,
            startTime: occurrence.startTime,
            endTime: occurrence.endTime,
            status: 'SCHEDULED',
          },
        });
        if (group.members.length > 0) {
          await tx.attendanceRecord.createMany({
            data: group.members.map((m) => ({
              tenantId,
              sessionId: session.id,
              playerId: m.playerId,
              status: 'UNMARKED' as const,
              version: 1,
            })),
          });
        }
        await this.auditService.logEvent(
          {
            tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'ATTENDANCE_SESSION_CREATED',
            resourceType: 'AttendanceSession',
            resourceId: session.id,
            metadata: {
              source: 'TIMETABLE',
              groupId: group.id,
              sessionDate: today,
              startTime: occurrence.startTime,
              initialRosterCount: group.members.length,
            },
          },
          tx,
        );
        return { sessionId: session.id, created: true };
      },
    );
  }

  private async timeZone(tx: TenantTransactionClient, tenantId: string): Promise<string> {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return tenant?.timezone || 'Africa/Cairo';
  }
}
