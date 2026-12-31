import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';
import { loadAcademyBrand } from '../../common/academy-brand';
import { atRiskNotification } from '@academy/shared';
import { NotificationsService } from '../notifications/notifications.service';
import { AtRiskPlayersService } from './at-risk-players.service';
import { ReportsService } from './reports.service';

/** Friday (0 = Sunday), 22:00 academy time (owner decision 2026-11-28). */
export const WEEKLY_REPORT_WEEKDAY = 5;
export const WEEKLY_REPORT_HOUR = 22;
const TICK_MS = 10 * 60 * 1000;

interface Recipient {
  tenant_id: string;
  tenant_name: string;
  timezone: string | null;
  user_id: string;
  email: string;
  name: string;
}

/** The academy's local weekday, hour and date at `now`. */
export function localClock(
  timeZone: string | null | undefined,
  now: Date,
): { weekday: number; hour: number; date: string } {
  let zone = timeZone || 'Africa/Cairo';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch {
    zone = 'Africa/Cairo';
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    weekday: weekdays.indexOf(get('weekday')),
    hour: Number(get('hour')),
    date: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

const WEEK_HOURS = 7 * 24;

/**
 * Whether it is the report's hour in any time zone (UTC-12 to UTC+14). Outside those hours the database is not asked:
 * a question every 10 minutes kept a database that sleeps when idle awake all month (outage of 2026-12-30).
 */
export function isReportHourSomewhere(now: Date): boolean {
  const hourOfWeek = now.getUTCDay() * 24 + now.getUTCHours();
  const reportHour = WEEKLY_REPORT_WEEKDAY * 24 + WEEKLY_REPORT_HOUR;
  const sinceEarliest = (hourOfWeek - (reportHour - 14) + WEEK_HOURS) % WEEK_HOURS;
  // 26 hours between the first and the last zone, and the hour itself; half-hour zones fall inside.
  return sinceEarliest <= 26;
}

/**
 * Sends each active academy's weekly report to its owners on Friday at 22:00 academy time (owner decision
 * 2026-11-28). Checks every 10 minutes; `claim_weekly_report` makes the send happen once per academy and week even
 * across restarts or several API instances. With it, the owners get a notification naming the players who may leave
 * (owner request 2026-12-31). Disabled in tests and with WEEKLY_REPORTS=off.
 */
@Injectable()
export class WeeklyReportJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WeeklyReportJob.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(EmailService) private readonly email: EmailService,
    @Inject(AtRiskPlayersService) private readonly atRisk: AtRiskPlayersService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.VITEST ||
      process.env.WEEKLY_REPORTS === 'off'
    ) {
      return;
    }
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass: sends the reports that are due now. Returns how many academies were sent. */
  async tick(now: Date = new Date()): Promise<number> {
    if (this.running || !isReportHourSomewhere(now)) return 0;
    this.running = true;
    try {
      const recipients = await this.prisma.$queryRaw<
        Recipient[]
      >`SELECT * FROM public.weekly_report_recipients()`;
      const byTenant = new Map<string, Recipient[]>();
      for (const r of recipients) {
        byTenant.set(r.tenant_id, [...(byTenant.get(r.tenant_id) ?? []), r]);
      }
      let sent = 0;
      for (const [tenantId, owners] of byTenant) {
        const clock = localClock(owners[0]!.timezone, now);
        if (clock.weekday !== WEEKLY_REPORT_WEEKDAY || clock.hour !== WEEKLY_REPORT_HOUR) continue;
        try {
          if (await this.sendFor(tenantId, owners, clock.date)) sent++;
        } catch (err) {
          this.logger.error(
            `Weekly report for academy ${tenantId} failed: ${(err as Error).message}`,
          );
        }
      }
      return sent;
    } catch (err) {
      this.logger.error(`Weekly report pass failed: ${(err as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async sendFor(
    tenantId: string,
    owners: Recipient[],
    periodEnd: string,
  ): Promise<boolean> {
    const claimed = await this.prisma.$queryRaw<Array<{ claimed: boolean }>>`
      SELECT public.claim_weekly_report(${tenantId}::uuid, ${periodEnd}::date) AS claimed`;
    if (!claimed[0]?.claimed) return false;
    await this.tellWhoMayLeave(tenantId, owners);

    const report = await this.prisma.withTenantTransaction(
      { tenantId, actorUserId: owners[0]!.user_id },
      (tx) => this.reports.buildReport(tx, tenantId, { period: 'week', date: periodEnd }),
    );
    const brand = await loadAcademyBrand(this.prisma, tenantId);
    for (const owner of owners) {
      await this.email.sendWeeklyAcademyReport({
        to: owner.email,
        ownerName: owner.name,
        academyName: owner.tenant_name,
        brand,
        report,
      });
    }
    this.logger.log(`Weekly report sent for academy ${tenantId} (${owners.length} owner(s))`);
    return true;
  }

  /** Nobody at risk: no notification. Never stops the report. */
  private async tellWhoMayLeave(tenantId: string, owners: Recipient[]): Promise<void> {
    const senderUserId = owners[0]!.user_id;
    try {
      const { players } = await this.atRisk.list(
        { tenantId, actorUserId: senderUserId, role: 'OWNER', locale: 'ar' },
        {},
      );
      if (players.length === 0) return;
      const text = atRiskNotification(players.map((p) => p.name));
      for (const owner of owners) {
        await this.notifications.createNotification({
          userId: owner.user_id,
          senderUserId,
          tenantId,
          type: 'SYSTEM',
          href: '/reports',
          ...text,
        });
      }
    } catch (err) {
      this.logger.warn(
        `At-risk notification for academy ${tenantId} failed: ${(err as Error).message}`,
      );
    }
  }
}
