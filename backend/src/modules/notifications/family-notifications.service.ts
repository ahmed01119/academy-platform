import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { TenantTransactionClient } from '@academy/database';
import {
  attendanceNotification,
  familyNotificationIn,
  type FamilyAttendanceStatus,
  type FamilyNotificationText,
} from '@academy/shared';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PushService, type PushMessage } from './push.service';

export interface FamilyActor {
  tenantId: string;
  actorUserId: string;
}

/** One piece of news about a player. The same `key` never reaches the same guardian twice. */
export interface FamilyNews extends FamilyNotificationText {
  playerId: string;
  type: 'SYSTEM' | 'SUBSCRIPTION';
  key: string;
}

interface CreatedRow {
  user_id: string;
  title: string;
  body: string;
  href: string;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
  locale: string | null;
}

/** Closing or correcting an older session is bookkeeping, not news. */
export const NEWS_DAYS = 2;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** What a family is told when a session closes: an excused absence came from them. */
const TOLD: FamilyAttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT'];

/**
 * Tells guardians about their children (owner decision 2026-12-31): attendance when the session closes, a correction
 * afterwards, and a subscription about to renew. In the app, and on the phones they allowed. Nothing here ever fails
 * the work it reports on: the public methods log and return.
 */
@Injectable()
export class FamilyNotificationsService {
  private readonly logger = new Logger(FamilyNotificationsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PushService) private readonly push: PushService,
    @Optional() @Inject(RealtimeService) private readonly realtime?: RealtimeService,
  ) {}

  /** The attendance of sessions that have just closed. Safe to repeat. */
  async attendanceClosed(actor: FamilyActor, sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return;
    await this.tell(actor, 'attendance', async (tx) => {
      const records = await this.closedRecords(tx, actor.tenantId, {
        sessionId: { in: sessionIds },
      });
      return records
        .filter((r) => (TOLD as string[]).includes(r.status))
        .map((r) => ({
          ...this.attendanceNews(r),
          key: `attendance:${r.sessionId}:${r.playerId}`,
        }));
    });
  }

  /** A closed session's record that staff changed. */
  async attendanceCorrected(
    actor: FamilyActor,
    change: { sessionId: string; playerId: string; previousStatus: string },
  ): Promise<void> {
    await this.tell(actor, 'attendance correction', async (tx) => {
      const { sessionId, playerId } = change;
      const records = await this.closedRecords(tx, actor.tenantId, { sessionId, playerId });
      const key = `attendance:${sessionId}:${playerId}`;
      // The first status of a player who had none is not a correction to his family.
      return change.previousStatus === 'UNMARKED'
        ? records.map((r) => ({ ...this.attendanceNews(r), key }))
        : records.map((r) => ({ ...this.attendanceNews(r, true), key: `${key}:v${r.version}` }));
    });
  }

  /** Creates the news `collect` returns, then refreshes the guardians' pages and sends to their phones. */
  async tell(
    actor: FamilyActor,
    what: string,
    collect: (tx: TenantTransactionClient) => Promise<FamilyNews[]>,
  ): Promise<number> {
    try {
      const rows = await this.prisma.withTenantTransaction(
        { tenantId: actor.tenantId, actorUserId: actor.actorUserId },
        async (tx) => {
          const news = await collect(tx);
          if (news.length === 0) return [];
          const items = JSON.stringify(
            news.map(({ playerId, ...n }) => ({ player_id: playerId, ...n })),
          );
          return tx.$queryRaw<CreatedRow[]>`
            SELECT user_id::text, title, body, href, endpoint, p256dh, auth, locale
            FROM public.notify_player_guardians(${actor.tenantId}::uuid, ${items}::jsonb)`;
        },
      );
      if (rows.length === 0) return 0;
      this.realtime?.publish([...new Set(rows.map((r) => r.user_id))], 'notification');
      await this.push.send(rows.flatMap(toMessage));
      return rows.length;
    } catch (err) {
      this.logger.warn(`Family notification (${what}) failed: ${(err as Error)?.message}`);
      return 0;
    }
  }

  /** Marked players of closed, recent sessions, those who have a guardian account only. */
  private async closedRecords(
    tx: TenantTransactionClient,
    tenantId: string,
    where: { sessionId: string | { in: string[] }; playerId?: string },
  ) {
    const records = await tx.attendanceRecord.findMany({
      where: {
        tenantId,
        ...where,
        status: { not: 'UNMARKED' },
        session: {
          status: 'CLOSED',
          sessionDate: { gte: new Date(Date.now() - NEWS_DAYS * DAY_MS) },
        },
      },
      select: {
        sessionId: true,
        playerId: true,
        status: true,
        version: true,
        session: { select: { groupName: true, sessionDate: true, startTime: true } },
      },
    });
    if (records.length === 0) return [];
    const players = await tx.player.findMany({
      where: {
        tenantId,
        id: { in: [...new Set(records.map((r) => r.playerId))] },
        guardians: { some: { userId: { not: null } } },
      },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(players.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
    return records.flatMap((r) => {
      const playerName = names.get(r.playerId);
      return playerName ? [{ ...r, playerName }] : [];
    });
  }

  private attendanceNews(
    r: Awaited<ReturnType<FamilyNotificationsService['closedRecords']>>[number],
    corrected = false,
  ): Omit<FamilyNews, 'key'> {
    return {
      playerId: r.playerId,
      type: 'SYSTEM',
      ...attendanceNotification({
        playerName: r.playerName,
        groupName: r.session.groupName,
        date: r.session.sessionDate.toISOString().slice(0, 10),
        startTime: r.session.startTime,
        status: r.status as FamilyAttendanceStatus,
        corrected,
      }),
    };
  }
}

/** The phone message of a created notification, in the device's language. None without a device. */
function toMessage(row: CreatedRow): PushMessage[] {
  if (!row.endpoint || !row.p256dh || !row.auth) return [];
  return [
    {
      userId: row.user_id,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      href: row.href,
      ...familyNotificationIn(row.locale ?? 'ar', { title: row.title, body: row.body }),
    },
  ];
}
