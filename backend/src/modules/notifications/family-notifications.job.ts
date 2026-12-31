import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { closeEndedSessions } from '../attendance/attendance-window';
import { upcomingRenewals } from '../finance/subscription-reminders';
import { DAY_MS, FamilyNotificationsService, NEWS_DAYS } from './family-notifications.service';

const TICK_MS = 60 * 60 * 1000;
/** Right after the hourly subscription renewal, so a database that sleeps when idle wakes once for both. */
const FIRST_RUN_MS = 90 * 1000;
/** Sessions closed this recently are looked at again: a restart in the middle of telling the families loses nothing. */
const CATCH_UP_MS = 6 * 60 * 60 * 1000;
/** Reminders arrive between 10:00 and 20:59 academy time. */
const FIRST_HOUR = 10;
const LAST_HOUR = 20;

/**
 * Hourly (owner decision 2026-12-31): the attendance of sessions that closed by themselves (nobody pressed "close"),
 * and subscriptions that renew within three days. Disabled in tests and with FAMILY_NOTIFICATIONS=off, which leaves
 * only the notifications sent when staff finish or correct attendance.
 */
@Injectable()
export class FamilyNotificationsJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FamilyNotificationsJob.name);
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FamilyNotificationsService) private readonly families: FamilyNotificationsService,
  ) {}

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.VITEST ||
      process.env.FAMILY_NOTIFICATIONS === 'off'
    ) {
      return;
    }
    this.timers = [
      setTimeout(() => {
        void this.tick();
        const hourly = setInterval(() => void this.tick(), TICK_MS);
        hourly.unref?.();
        this.timers.push(hourly);
      }, FIRST_RUN_MS),
    ];
    for (const t of this.timers) t.unref?.();
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  async tick(now: Date = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // The active academies and an owner to act as (the runtime role cannot list academies itself).
      const owners = await this.prisma.$queryRaw<
        Array<{ tenant_id: string; timezone: string | null; user_id: string }>
      >`SELECT tenant_id, timezone, user_id FROM public.weekly_report_recipients()`;
      for (const o of new Map(owners.map((row) => [row.tenant_id, row])).values()) {
        const actor = { tenantId: o.tenant_id, actorUserId: o.user_id };
        try {
          const closed = await this.prisma.withTenantTransaction(actor, async (tx) => {
            await closeEndedSessions(tx, o.tenant_id, o.timezone);
            return tx.attendanceSession.findMany({
              where: {
                tenantId: o.tenant_id,
                status: 'CLOSED',
                sessionDate: { gte: new Date(now.getTime() - NEWS_DAYS * DAY_MS) },
                closedAt: { gte: new Date(now.getTime() - CATCH_UP_MS) },
              },
              select: { id: true },
            });
          });
          await this.families.attendanceClosed(
            actor,
            closed.map((s) => s.id),
          );
          const hour = hourIn(o.timezone, now);
          if (hour >= FIRST_HOUR && hour <= LAST_HOUR) {
            await this.families.tell(actor, 'subscription renewal', (tx) =>
              upcomingRenewals(tx, o.tenant_id, now),
            );
          }
        } catch (err) {
          this.logger.error(
            `Family notifications for academy ${o.tenant_id} failed: ${(err as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.error(`Family notifications pass failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}

/** The hour of the day in the academy's time zone (Cairo when it is missing or unknown). */
export function hourIn(timeZone: string | null | undefined, now: Date): number {
  const read = (zone: string) =>
    Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(now),
    );
  try {
    return read(timeZone || 'Africa/Cairo');
  } catch {
    return read('Africa/Cairo');
  }
}
