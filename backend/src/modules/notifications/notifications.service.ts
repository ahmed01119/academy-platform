import { Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service';
import { PrismaService } from '../database/prisma.service';
import { singleRow } from '../../common/db-function-error';
import type { NotificationType } from '@academy/shared';
import { ErrorCode } from '@academy/shared';
import { PushService } from './push.service';

export interface CreateNotificationDto {
  /** Recipient. */
  userId: string;
  /**
   * The user on whose behalf the notification is sent (the authenticated actor of the request). The database checks
   * that this sender may notify the recipient (Phase 3A.2, create_app_notification).
   */
  senderUserId: string;
  tenantId?: string;
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
  /** false: under the bell only, for news that asks nothing of the reader. */
  phone?: boolean;
}

export interface ListNotificationsOptions {
  limit?: number;
  offset?: number;
  unreadOnly?: boolean;
}

/**
 * In-app notifications. Every query runs in the actor context of the signed-in user, so RLS
 * (app_notifications_owner) limits it to that user's own notifications. Creation goes through the
 * create_app_notification database function, the only insert path the runtime database role has.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional() @Inject(RealtimeService) private readonly realtime?: RealtimeService,
    @Optional() @Inject(PushService) private readonly push?: PushService,
  ) {}

  async listUserNotifications(
    userId: string,
    tenantId?: string,
    options?: ListNotificationsOptions,
  ) {
    const limit = Math.min(options?.limit ?? 20, 100);
    const offset = Math.max(options?.offset ?? 0, 0);

    const whereClause: { userId: string; tenantId?: string | null; readAt?: null } = {
      userId,
      ...(options?.unreadOnly ? { readAt: null } : {}),
      ...(tenantId ? { tenantId } : {}),
    };

    return this.prisma.withAuthLookupTransaction({ actorUserId: userId }, async (tx) => {
      const items = await tx.appNotification.findMany({
        where: whereClause,
        omit: { dedupeKey: true },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      });
      const unreadCount = await tx.appNotification.count({
        where: { userId, readAt: null, ...(tenantId ? { tenantId } : {}) },
      });
      const totalCount = await tx.appNotification.count({ where: whereClause });
      return { items, unreadCount, totalCount };
    });
  }

  async getUnreadCount(userId: string, tenantId?: string): Promise<number> {
    return this.prisma.withAuthLookupTransaction({ actorUserId: userId }, (tx) =>
      tx.appNotification.count({
        where: { userId, readAt: null, ...(tenantId ? { tenantId } : {}) },
      }),
    );
  }

  async markAsRead(userId: string, notificationId: string) {
    return this.prisma.withAuthLookupTransaction({ actorUserId: userId }, async (tx) => {
      const notification = await tx.appNotification.findFirst({
        where: { id: notificationId, userId },
      });

      if (!notification) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'Notification not found or access denied',
        });
      }

      return tx.appNotification.update({
        where: { id: notificationId },
        data: { readAt: new Date() },
        omit: { dedupeKey: true },
      });
    });
  }

  async markAllAsRead(userId: string, tenantId?: string) {
    await this.prisma.withAuthLookupTransaction({ actorUserId: userId }, (tx) =>
      tx.appNotification.updateMany({
        where: { userId, readAt: null, ...(tenantId ? { tenantId } : {}) },
        data: { readAt: new Date() },
      }),
    );

    return { success: true };
  }

  /**
   * Creates a notification through public.create_app_notification. The sender is placed in the transaction context
   * (and the tenant, for tenant notifications); the function then verifies that the sender may notify the recipient
   * and validates type, text and link. Returns the new notification's id.
   */
  /**
   * Notifies every active platform admin and owner, each on their own (one failure never skips the others), and
   * tells all their open pages that the academy applications changed (owner decision 2026-11-29: everyone sees a new
   * or reviewed application at the same time). `exceptUserId` gets no notification (the reviewer) but their pages
   * still refresh. Never throws; returns how many notifications were created.
   */
  async notifyPlatformStaff(
    dto: Omit<CreateNotificationDto, 'userId' | 'tenantId'> & { exceptUserId?: string },
  ): Promise<number> {
    let staff: Array<{ id: string }> = [];
    try {
      staff = await this.prisma.user.findMany({
        where: {
          OR: [{ isPlatformSuperAdmin: true }, { isPlatformOwner: true }],
          isSuspended: false,
        },
        select: { id: true },
      });
    } catch (err) {
      this.logger.warn(`Could not list platform staff to notify: ${(err as Error)?.message}`);
    }
    const { exceptUserId, ...notification } = dto;
    let created = 0;
    for (const member of staff) {
      if (member.id === exceptUserId) continue;
      try {
        await this.createNotification({ ...notification, userId: member.id });
        created++;
      } catch (err) {
        this.logger.warn(`Could not notify platform user ${member.id}: ${(err as Error)?.message}`);
      }
    }
    this.realtime?.publish(
      [...staff.map((m) => m.id), ...(exceptUserId ? [exceptUserId] : [])],
      'applications',
    );
    return created;
  }

  async createNotification(dto: CreateNotificationDto): Promise<{ id: string }> {
    const insert = async (
      tx: Parameters<Parameters<PrismaService['withAuthLookupTransaction']>[1]>[0],
    ): Promise<{ id: string }> => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT public.create_app_notification(
          ${dto.userId}::uuid, ${dto.tenantId ?? null}::uuid, ${dto.type}, ${dto.title}, ${dto.body},
          ${dto.href ?? null}
        )::text AS id`;
      return { id: singleRow(rows).id };
    };

    const created = await (dto.tenantId
      ? this.prisma.withTenantTransaction(
          { tenantId: dto.tenantId, actorUserId: dto.senderUserId },
          insert,
        )
      : this.prisma.withAuthLookupTransaction({ actorUserId: dto.senderUserId }, insert));
    this.announce(dto.senderUserId, [{ id: created.id, userId: dto.userId }], dto.phone);
    return created;
  }

  /**
   * Committed notifications: the recipients' open pages refresh their bell now (owner decision 2026-11-29), and their
   * phones get them (owner request 2026-12-31). Does not wait for the phones and never throws.
   */
  announce(
    senderUserId: string,
    created: Array<{ id: string; userId: string }>,
    phone = true,
  ): void {
    if (created.length === 0) return;
    this.realtime?.publish(
      created.map((c) => c.userId),
      'notification',
    );
    if (phone) {
      void this.push?.deliver(
        senderUserId,
        created.map((c) => c.id),
      );
    }
  }
}
