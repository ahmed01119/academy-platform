import { describe, expect, it, vi } from 'vitest';
import { isReportHourSomewhere, localClock, WeeklyReportJob } from './weekly-report.job';
import type { PrismaService } from '../database/prisma.service';
import type { ReportsService } from './reports.service';
import type { EmailService } from '../email/email.service';
import type { AtRiskPlayersService } from './at-risk-players.service';
import type { NotificationsService } from '../notifications/notifications.service';

const TENANT = '00000000-0000-4000-8000-000000000201';
const owners = [
  {
    tenant_id: TENANT,
    tenant_name: 'Stars',
    timezone: 'Africa/Cairo',
    user_id: 'u1',
    email: 'o1@example.com',
    name: 'Owner 1',
  },
  {
    tenant_id: TENANT,
    tenant_name: 'Stars',
    timezone: 'Africa/Cairo',
    user_id: 'u2',
    email: 'o2@example.com',
    name: 'Owner 2',
  },
];

function jobWith(claimed: boolean, atRiskNames: string[] = []) {
  const queryRaw = vi
    .fn()
    .mockImplementation((strings: TemplateStringsArray) =>
      Promise.resolve(
        strings.join('').includes('weekly_report_recipients') ? owners : [{ claimed }],
      ),
    );
  const prisma = {
    $queryRaw: queryRaw,
    withTenantTransaction: vi.fn(async (_o: unknown, fn: (tx: unknown) => unknown) => fn({})),
  } as unknown as PrismaService;
  const reports = {
    buildReport: vi.fn().mockResolvedValue({ from: '2026-12-05', to: '2026-12-11' }),
  } as unknown as ReportsService;
  const email = {
    sendWeeklyAcademyReport: vi.fn().mockResolvedValue({ delivered: true }),
  } as unknown as EmailService;
  const atRisk = {
    list: vi.fn().mockResolvedValue({ players: atRiskNames.map((name) => ({ name })) }),
  };
  const notifications = { createNotification: vi.fn().mockResolvedValue({ id: 'n1' }) };
  const job = new WeeklyReportJob(
    prisma,
    reports,
    email,
    atRisk as unknown as AtRiskPlayersService,
    notifications as unknown as NotificationsService,
  );
  return { job, reports, email, atRisk, notifications };
}

describe('weekly academy report e-mail (owner decision 2026-11-28)', () => {
  it('reads the academy clock in its own time zone', () => {
    // Friday 2026-12-11 20:30 UTC = 22:30 in Cairo (winter, UTC+2).
    expect(localClock('Africa/Cairo', new Date('2026-12-11T20:30:00Z'))).toEqual({
      weekday: 5,
      hour: 22,
      date: '2026-12-11',
    });
  });

  it('sends the week to every owner on Friday at 22:00', async () => {
    const { job, reports, email } = jobWith(true);
    expect(await job.tick(new Date('2026-12-11T20:05:00Z'))).toBe(1);
    expect(reports.buildReport).toHaveBeenCalledWith(expect.anything(), TENANT, {
      period: 'week',
      date: '2026-12-11',
    });
    expect(email.sendWeeklyAcademyReport).toHaveBeenCalledTimes(2);
  });

  it('sends nothing at another hour or day', async () => {
    const { job, email } = jobWith(true);
    expect(await job.tick(new Date('2026-12-11T18:05:00Z'))).toBe(0); // Friday 20:05
    expect(await job.tick(new Date('2026-12-10T20:05:00Z'))).toBe(0); // Thursday 22:05
    expect(email.sendWeeklyAcademyReport).not.toHaveBeenCalled();
  });

  it('sends once per week: an already claimed week is skipped', async () => {
    const { job, email } = jobWith(false);
    expect(await job.tick(new Date('2026-12-11T20:15:00Z'))).toBe(0);
    expect(email.sendWeeklyAcademyReport).not.toHaveBeenCalled();
  });
});

describe('who may leave, with the weekly report (owner request 2026-12-31)', () => {
  const FRIDAY = new Date('2026-12-11T20:05:00Z');

  it('tells every owner once, naming the first three', async () => {
    const { job, atRisk, notifications } = jobWith(true, ['Ali', 'Omar', 'Mona', 'Sara', 'Hany']);
    await job.tick(FRIDAY);
    expect(atRisk.list).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT, actorUserId: 'u1', role: 'OWNER' }),
      {},
    );
    expect(notifications.createNotification.mock.calls.map(([n]) => n.userId)).toEqual([
      'u1',
      'u2',
    ]);
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT,
        href: '/reports',
        body: '5 may leave the academy: Ali, Omar, Mona and 2 more. Call them this week.',
      }),
    );
  });

  it('stays silent when nobody is at risk or the week was already sent', async () => {
    const calm = jobWith(true);
    await calm.job.tick(FRIDAY);
    expect(calm.notifications.createNotification).not.toHaveBeenCalled();
    const repeated = jobWith(false, ['Ali']);
    await repeated.job.tick(FRIDAY);
    expect(repeated.notifications.createNotification).not.toHaveBeenCalled();
  });

  it('still sends the report when the list fails', async () => {
    const { job, atRisk, email } = jobWith(true);
    atRisk.list.mockRejectedValue(new Error('down'));
    expect(await job.tick(FRIDAY)).toBe(1);
    expect(email.sendWeeklyAcademyReport).toHaveBeenCalledTimes(2);
  });
});

describe('when the database is asked at all', () => {
  it('covers Friday 22:00 in every time zone', () => {
    for (const timeZone of [
      'Pacific/Kiritimati',
      'Asia/Kolkata',
      'Africa/Cairo',
      'UTC',
      'Pacific/Pago_Pago',
    ]) {
      for (let h = 0; h < 7 * 24 * 2; h += 1) {
        const at = new Date(Date.UTC(2026, 11, 6) + h * 30 * 60 * 1000);
        const local = localClock(timeZone, at);
        if (local.weekday === 5 && local.hour === 22) expect(isReportHourSomewhere(at)).toBe(true);
      }
    }
  });

  it('leaves the database asleep the rest of the week', () => {
    expect(isReportHourSomewhere(new Date('2026-12-11T07:59:00Z'))).toBe(false);
    expect(isReportHourSomewhere(new Date('2026-12-12T11:00:00Z'))).toBe(false);
    expect(isReportHourSomewhere(new Date('2026-12-09T20:00:00Z'))).toBe(false);
  });
});
