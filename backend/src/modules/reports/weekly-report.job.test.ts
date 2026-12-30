import { describe, expect, it, vi } from 'vitest';
import { isReportHourSomewhere, localClock, WeeklyReportJob } from './weekly-report.job';
import type { PrismaService } from '../database/prisma.service';
import type { ReportsService } from './reports.service';
import type { EmailService } from '../email/email.service';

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

function jobWith(claimed: boolean) {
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
  return { job: new WeeklyReportJob(prisma, reports, email), reports, email };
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
