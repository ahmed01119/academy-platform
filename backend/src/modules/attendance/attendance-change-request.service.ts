import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  ErrorCode,
  type AttendanceChangeRequestItem,
  type AttendanceChangeRequestQuery,
  type CreateAttendanceChangeRequest,
  type DecideAttendanceChangeRequest,
  type TenantContext,
} from '@academy/shared';
import type { TenantTransactionClient } from '@academy/database';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FamilyNotificationsService } from '../notifications/family-notifications.service';
import { NotificationsService } from '../notifications/notifications.service';

const REQUEST_INCLUDE = {
  session: {
    select: {
      groupName: true,
      sessionDate: true,
      startTime: true,
      branch: { select: { name: true } },
    },
  },
  player: { select: { firstName: true, lastName: true } },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
} as const;

/** The owner and the admins approve requests and change closed sessions directly (owner decision 2026-12-28). */
export function isApprover(tenantContext: TenantContext): boolean {
  return tenantContext.role === 'OWNER' || tenantContext.role === 'MANAGER';
}

/**
 * Changes to a closed session (owner decisions 2026-12-28). The owner, the admins and the coaches given the permission
 * change it directly; any other coach asks (a reason is optional, 2026-12-29) and an admin or the owner approves or rejects it (notified both
 * ways). Every change goes through the correction history (attendance_corrections + attendance_events + audit).
 */
@Injectable()
export class AttendanceChangeRequestService {
  private readonly logger = new Logger(AttendanceChangeRequestService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Optional()
    @Inject(NotificationsService)
    private readonly notifications?: NotificationsService,
    @Optional()
    @Inject(FamilyNotificationsService)
    private readonly familyNotifications?: FamilyNotificationsService,
  ) {}

  async create(
    tenantContext: TenantContext,
    dto: CreateAttendanceChangeRequest,
  ): Promise<AttendanceChangeRequestItem> {
    const reason = dto.reason?.trim() || null;
    const { item, ownerIds, applied, previousStatus } = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const session = await tx.attendanceSession.findUnique({
          where: { tenantId_id: { tenantId, id: dto.sessionId } },
          select: { id: true, status: true },
        });
        if (!session) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Attendance session not found',
          });
        }
        if (session.status !== 'CLOSED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'This session is still open: change the attendance directly',
          });
        }
        const player = await tx.player.findUnique({
          where: { tenantId_id: { tenantId, id: dto.playerId } },
          select: { id: true },
        });
        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found in this academy',
          });
        }
        const pending = await tx.attendanceChangeRequest.findFirst({
          where: { tenantId, sessionId: dto.sessionId, playerId: dto.playerId, status: 'PENDING' },
          select: { id: true },
        });
        if (pending) {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message:
              'A change request for this player in this session is already waiting for approval',
          });
        }

        const ownerApplies = await this.canApplyDirectly(tx, tenantContext);
        const request = await tx.attendanceChangeRequest.create({
          data: {
            tenantId,
            sessionId: dto.sessionId,
            playerId: dto.playerId,
            requestedStatus: dto.requestedStatus,
            reason,
            requestedByUserId: tenantContext.actorUserId,
            ...(ownerApplies
              ? {
                  status: 'APPROVED' as const,
                  decidedByUserId: tenantContext.actorUserId,
                  decidedAt: new Date(),
                }
              : {}),
          },
        });
        const previousStatus = ownerApplies ? await this.apply(tx, tenantContext, request) : null;

        await this.auditService.logEvent(
          {
            tenantId,
            actorUserId: tenantContext.actorUserId,
            action: ownerApplies ? 'ATTENDANCE_CHANGE_APPLIED' : 'ATTENDANCE_CHANGE_REQUESTED',
            resourceType: 'AttendanceChangeRequest',
            resourceId: request.id,
            metadata: {
              sessionId: dto.sessionId,
              playerId: dto.playerId,
              requestedStatus: dto.requestedStatus,
              reason,
            },
          },
          tx,
        );

        const owners = ownerApplies
          ? []
          : await tx.tenantMembership.findMany({
              where: {
                tenantId,
                role: { in: ['OWNER', 'MANAGER'] },
                status: 'ACTIVE',
                userId: { not: tenantContext.actorUserId },
              },
              select: { userId: true },
            });
        const full = await tx.attendanceChangeRequest.findUniqueOrThrow({
          where: { id: request.id },
          include: REQUEST_INCLUDE,
        });
        return {
          item: await this.toItem(tx, full),
          ownerIds: owners.map((o) => o.userId),
          applied: ownerApplies,
          previousStatus,
        };
      },
    );

    this.tellFamily(tenantContext, dto, previousStatus);
    if (!applied) {
      for (const ownerId of ownerIds) {
        await this.notify(
          tenantContext,
          ownerId,
          'Attendance change request',
          `${item.requestedByName ?? 'A staff member'} asks to change ${item.playerName} to ${item.requestedStatus} in ${item.groupName} (${item.sessionDate}).`,
        );
      }
    }
    return item;
  }

  async list(
    tenantContext: TenantContext,
    query: AttendanceChangeRequestQuery,
  ): Promise<AttendanceChangeRequestItem[]> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const rows = await tx.attendanceChangeRequest.findMany({
          where: {
            tenantId: tenantContext.tenantId,
            ...(query.status ? { status: query.status } : {}),
            // The owner and the admins see every request; a coach sees his own.
            ...(isApprover(tenantContext) ? {} : { requestedByUserId: tenantContext.actorUserId }),
          },
          include: REQUEST_INCLUDE,
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
          take: 200,
        });
        return Promise.all(rows.map((r) => this.toItem(tx, r)));
      },
    );
  }

  async approve(
    tenantContext: TenantContext,
    requestId: string,
    dto: DecideAttendanceChangeRequest,
  ): Promise<AttendanceChangeRequestItem> {
    return this.decide(tenantContext, requestId, 'APPROVED', dto);
  }

  async reject(
    tenantContext: TenantContext,
    requestId: string,
    dto: DecideAttendanceChangeRequest,
  ): Promise<AttendanceChangeRequestItem> {
    return this.decide(tenantContext, requestId, 'REJECTED', dto);
  }

  private async decide(
    tenantContext: TenantContext,
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    dto: DecideAttendanceChangeRequest,
  ): Promise<AttendanceChangeRequestItem> {
    if (!isApprover(tenantContext)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Only an admin or the academy owner approves or rejects attendance changes',
      });
    }
    const { item, requesterId, previousStatus } = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const request = await tx.attendanceChangeRequest.findUnique({
          where: { tenantId_id: { tenantId, id: requestId } },
        });
        if (!request) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Change request not found',
          });
        }
        if (request.status !== 'PENDING') {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message: 'This change request has already been decided',
          });
        }
        // Lock the decision: a second click or a second owner cannot decide it twice.
        const updated = await tx.attendanceChangeRequest.updateMany({
          where: { id: request.id, status: 'PENDING' },
          data: {
            status: decision,
            decidedByUserId: tenantContext.actorUserId,
            decidedAt: new Date(),
            decisionNote: dto.note?.trim() || null,
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message: 'This change request has already been decided',
          });
        }
        const previousStatus =
          decision === 'APPROVED' ? await this.apply(tx, tenantContext, request) : null;

        await this.auditService.logEvent(
          {
            tenantId,
            actorUserId: tenantContext.actorUserId,
            action:
              decision === 'APPROVED' ? 'ATTENDANCE_CHANGE_APPROVED' : 'ATTENDANCE_CHANGE_REJECTED',
            resourceType: 'AttendanceChangeRequest',
            resourceId: request.id,
            metadata: { note: dto.note?.trim() || null },
          },
          tx,
        );
        const full = await tx.attendanceChangeRequest.findUniqueOrThrow({
          where: { id: request.id },
          include: REQUEST_INCLUDE,
        });
        return {
          item: await this.toItem(tx, full),
          requesterId: request.requestedByUserId,
          previousStatus,
        };
      },
    );

    this.tellFamily(tenantContext, item, previousStatus);
    if (requesterId && requesterId !== tenantContext.actorUserId) {
      await this.notify(
        tenantContext,
        requesterId,
        decision === 'APPROVED' ? 'Attendance change approved' : 'Attendance change rejected',
        `${item.playerName} in ${item.groupName} (${item.sessionDate}): ${item.requestedStatus}.${item.decisionNote ? ` Note: ${item.decisionNote}` : ''}`,
      );
    }
    return item;
  }

  /** The owner, the admins and a coach given the permission change closed sessions directly. */
  async canApplyDirectly(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
  ): Promise<boolean> {
    if (isApprover(tenantContext)) return true;
    if (tenantContext.role !== 'COACH') return false;
    const membership = await tx.tenantMembership.findFirst({
      where: {
        tenantId: tenantContext.tenantId,
        userId: tenantContext.actorUserId,
        status: 'ACTIVE',
        role: 'COACH',
      },
      select: { canCorrectAttendance: true },
    });
    return Boolean(membership?.canCorrectAttendance);
  }

  /** The guardians hear about a change that was written; `previousStatus` is null when nothing changed. */
  private tellFamily(
    tenantContext: TenantContext,
    { sessionId, playerId }: { sessionId: string; playerId: string },
    previousStatus: string | null,
  ): void {
    if (previousStatus === null) return;
    void this.familyNotifications?.attendanceCorrected(tenantContext, {
      sessionId,
      playerId,
      previousStatus,
    });
  }

  /** Writes an approved change to the record, through the correction history. Returns the status it had, or null. */
  private async apply(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    request: {
      id: string;
      sessionId: string;
      playerId: string;
      requestedStatus: string;
      reason: string | null;
    },
  ): Promise<string | null> {
    const tenantId = tenantContext.tenantId;
    let record = await tx.attendanceRecord.findUnique({
      where: { sessionId_playerId: { sessionId: request.sessionId, playerId: request.playerId } },
    });
    if (!record) {
      record = await tx.attendanceRecord.create({
        data: {
          tenantId,
          sessionId: request.sessionId,
          playerId: request.playerId,
          status: 'UNMARKED',
          version: 1,
        },
      });
    }
    const previousStatus = record.status;
    const newStatus = request.requestedStatus as 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
    if (previousStatus === newStatus) return null;
    const isPresentOrLate = newStatus === 'PRESENT' || newStatus === 'LATE';
    await tx.attendanceRecord.update({
      where: { id: record.id },
      data: {
        status: newStatus,
        version: record.version + 1,
        checkInTime: isPresentOrLate ? record.checkInTime || new Date() : null,
        markedByUserId: tenantContext.actorUserId,
      },
    });
    const reason = request.reason
      ? `Approved change request: ${request.reason}`.slice(0, 500)
      : 'Approved change request';
    await tx.attendanceCorrection.create({
      data: {
        tenantId,
        recordId: record.id,
        previousStatus,
        newStatus,
        reason,
        correctedByUserId: tenantContext.actorUserId,
      },
    });
    await tx.attendanceEvent.create({
      data: {
        tenantId,
        recordId: record.id,
        sessionId: request.sessionId,
        playerId: request.playerId,
        actorUserId: tenantContext.actorUserId,
        previousStatus,
        newStatus,
        source: 'MANUAL',
        reason,
      },
    });
    return previousStatus;
  }

  private async toItem(
    tx: TenantTransactionClient,
    r: {
      id: string;
      sessionId: string;
      playerId: string;
      requestedStatus: string;
      reason: string | null;
      status: string;
      decidedAt: Date | null;
      decisionNote: string | null;
      createdAt: Date;
      session: {
        groupName: string;
        sessionDate: Date;
        startTime: string;
        branch: { name: string };
      };
      player: { firstName: string; lastName: string };
      requestedBy: { name: string } | null;
      decidedBy: { name: string } | null;
    },
  ): Promise<AttendanceChangeRequestItem> {
    const record = await tx.attendanceRecord.findUnique({
      where: { sessionId_playerId: { sessionId: r.sessionId, playerId: r.playerId } },
      select: { status: true },
    });
    return {
      id: r.id,
      sessionId: r.sessionId,
      groupName: r.session.groupName,
      branchName: r.session.branch.name,
      sessionDate: r.session.sessionDate.toISOString().slice(0, 10),
      startTime: r.session.startTime,
      playerId: r.playerId,
      playerName: `${r.player.firstName} ${r.player.lastName}`.trim(),
      currentStatus: (record?.status ?? 'UNMARKED') as AttendanceChangeRequestItem['currentStatus'],
      requestedStatus: r.requestedStatus as AttendanceChangeRequestItem['requestedStatus'],
      reason: r.reason,
      status: r.status as AttendanceChangeRequestItem['status'],
      requestedByName: r.requestedBy?.name ?? null,
      decidedByName: r.decidedBy?.name ?? null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async notify(tenantContext: TenantContext, userId: string, title: string, body: string) {
    if (!this.notifications) return;
    try {
      await this.notifications.createNotification({
        userId,
        senderUserId: tenantContext.actorUserId,
        tenantId: tenantContext.tenantId,
        type: 'SYSTEM',
        title,
        body,
        href: '/attendance/requests',
      });
    } catch (err) {
      // A notification that cannot be delivered never undoes the request or the decision.
      this.logger.warn(`Change request notification failed: ${(err as Error)?.message}`);
    }
  }
}
