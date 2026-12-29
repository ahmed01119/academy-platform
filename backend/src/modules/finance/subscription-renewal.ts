import type { TenantTransactionClient } from '@academy/database';
import { money } from '../../common/money';
import { todayIn } from '../attendance/attendance-window';

/*
 * Automatic renewal of player subscriptions (owner decision 2026-12-30). Every billing period is a subscription row of
 * its own, so unpaid months add up, the oldest is settled first, and the finance page, the portal's dues and online
 * payment work on them unchanged. The player's latest row (by start date) is the one that renews, with the same plan,
 * fee and discount, attended or not, while the player is active.
 */

const PERIOD_MONTHS: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 };
/** Statuses that stop the renewal. */
const NOT_RENEWED = new Set(['EXEMPT', 'PAUSED', 'EXPIRED']);
/** Most periods added to one player in one pass; the next pass goes on from there. */
const MAX_PERIODS = 60;

export interface RenewableSubscription {
  id: string;
  playerId: string;
  planId: string | null;
  status: string;
  startDate: Date;
  dueDate: Date;
  renewalDate: Date | null;
  feeAmount: Parameters<typeof money>[0];
  discountAmount: Parameters<typeof money>[0];
  paidAmount: Parameters<typeof money>[0];
  outstandingBalance: Parameters<typeof money>[0];
  plan: { billingPeriod: string } | null;
}

const isMonthEnd = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).getUTCDate() === 1;

/** `date` plus whole months, on `anchorDay` or the month's last day when it is shorter. */
export function addMonths(date: Date, months: number, anchorDay = date.getUTCDate()): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(anchorDay, lastDay)));
}

/** The day of the month a player renews on: a period clamped to a short month (28 Feb) goes back to the 31st. */
export function anchorDay(rowsByStart: Array<{ startDate: Date }>): number {
  let day = 0;
  for (let i = rowsByStart.length - 1; i >= 0; i--) {
    const start = rowsByStart[i]!.startDate;
    day = Math.max(day, start.getUTCDate());
    if (!isMonthEnd(start)) break;
  }
  return day;
}

/**
 * When the period after a player's latest subscription starts: once its plan's length has passed and never before the
 * renewal date written on it. Null when it does not renew (per session, exempt, paused, expired or free).
 */
export function nextPeriodStart(rowsByStart: RenewableSubscription[]): Date | null {
  const latest = rowsByStart.at(-1);
  if (!latest || NOT_RENEWED.has(latest.status)) return null;
  const months = PERIOD_MONTHS[latest.plan?.billingPeriod ?? 'MONTHLY'];
  if (!months || netFee(latest) <= 0) return null;
  const byLength = addMonths(latest.startDate, months, anchorDay(rowsByStart));
  const written = latest.renewalDate ?? latest.dueDate;
  return written > byLength ? written : byLength;
}

export function netFee(s: Pick<RenewableSubscription, 'feeAmount' | 'discountAmount'>): number {
  return money(Math.max(0, money(s.feeAmount) - money(s.discountAmount)));
}

export const SUBSCRIPTION_ORDER = [
  { startDate: 'asc' as const },
  { createdAt: 'asc' as const },
  { id: 'asc' as const },
];

export function groupByPlayer<T extends { playerId: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const own = out.get(r.playerId);
    if (own) own.push(r);
    else out.set(r.playerId, [r]);
  }
  return out;
}

async function activeSubscriptions(
  tx: TenantTransactionClient,
  tenantId: string,
  playerIds?: string[],
): Promise<Map<string, RenewableSubscription[]>> {
  return groupByPlayer(
    await tx.playerSubscription.findMany({
      where: {
        tenantId,
        player: { status: 'ACTIVE' },
        ...(playerIds ? { playerId: { in: playerIds } } : {}),
      },
      include: { plan: { select: { billingPeriod: true } } },
      orderBy: SUBSCRIPTION_ORDER,
    }),
  );
}

/**
 * Adds the periods that have started since each player's latest subscription. Runs before balances are read and from
 * an hourly job. Safe to repeat and to run at the same time from several places. Returns how many periods it added.
 */
export async function renewSubscriptions(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId?: string,
  now: Date = new Date(),
): Promise<number> {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { timezone: true },
  });
  const today = new Date(`${todayIn(tenant?.timezone, now)}T00:00:00Z`);
  const isDue = (rows: RenewableSubscription[]) => {
    const next = nextPeriodStart(rows);
    return next !== null && next <= today;
  };
  const read = await activeSubscriptions(tx, tenantId, playerId ? [playerId] : undefined);
  const due = [...read].filter(([, rows]) => isDue(rows)).map(([id]) => id);
  if (due.length === 0) return 0;

  // Read again under the lock: another request may have just added them.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`renewal|${tenantId}`}))`;
  let added = 0;
  for (const rows of (await activeSubscriptions(tx, tenantId, due)).values()) {
    for (let i = 0; i < MAX_PERIODS; i++) {
      const start = nextPeriodStart(rows);
      if (!start || start > today) break;
      const latest = rows.at(-1)!;
      const fee = netFee(latest);
      // Paid in advance on any earlier period: it moves to the new one, month after month until it is used up.
      let credit = 0;
      for (const row of rows) {
        if (credit >= fee) break;
        const surplus =
          money(row.outstandingBalance) > 0 ? 0 : money(money(row.paidAmount) - netFee(row));
        if (surplus <= 0) continue;
        const moved = Math.min(surplus, money(fee - credit));
        row.paidAmount = money(money(row.paidAmount) - moved);
        credit = money(credit + moved);
        await tx.playerSubscription.update({
          where: { id: row.id },
          data: { paidAmount: row.paidAmount },
        });
      }
      const outstanding = money(fee - credit);
      const months = PERIOD_MONTHS[latest.plan?.billingPeriod ?? 'MONTHLY']!;
      const created = await tx.playerSubscription.create({
        data: {
          tenantId,
          playerId: latest.playerId,
          planId: latest.planId,
          status: outstanding === 0 ? 'ACTIVE' : credit > 0 ? 'PARTIAL' : 'OVERDUE',
          startDate: start,
          dueDate: start,
          renewalDate: addMonths(start, months, anchorDay([...rows, { startDate: start }])),
          feeAmount: money(latest.feeAmount),
          discountAmount: money(latest.discountAmount),
          paidAmount: credit,
          outstandingBalance: outstanding,
          notes: 'Renewed automatically',
        },
        include: { plan: { select: { billingPeriod: true } } },
      });
      rows.push(created);
      added += 1;
    }
  }
  return added;
}

/** A player who comes back is not charged for the time he was stopped: his next period starts today. */
export async function resumeRenewal(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId: string,
  now: Date = new Date(),
): Promise<void> {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { timezone: true },
  });
  const today = new Date(`${todayIn(tenant?.timezone, now)}T00:00:00Z`);
  const rows = await tx.playerSubscription.findMany({
    where: { tenantId, playerId },
    include: { plan: { select: { billingPeriod: true } } },
    orderBy: SUBSCRIPTION_ORDER,
  });
  const next = nextPeriodStart(rows);
  if (next && next < today) {
    await tx.playerSubscription.update({
      where: { id: rows.at(-1)!.id },
      data: { renewalDate: today },
    });
  }
}

/**
 * Spreads a payment over a player's subscriptions: `first` when given, then the other unpaid ones, oldest first; what
 * is above everything he owes stays on the last one touched, as paid in advance.
 */
export function spreadPayment(
  amount: number,
  rowsByStart: Array<{ id: string; outstandingBalance: Parameters<typeof money>[0] }>,
  first?: string,
): Array<{ id: string; amount: number }> {
  const unpaid = rowsByStart.filter((r) => money(r.outstandingBalance) > 0);
  const ordered = [
    ...rowsByStart.filter((r) => r.id === first),
    ...unpaid.filter((r) => r.id !== first),
  ];
  if (ordered.length === 0) ordered.push(...rowsByStart.slice(-1));
  const parts: Array<{ id: string; amount: number }> = [];
  let rest = money(amount);
  for (const row of ordered) {
    if (rest <= 0) break;
    const part = Math.min(rest, money(row.outstandingBalance));
    if (part > 0) parts.push({ id: row.id, amount: money(part) });
    rest = money(rest - part);
  }
  if (rest > 0 && ordered.length > 0) {
    const last = parts.at(-1);
    if (last) last.amount = money(last.amount + rest);
    else parts.push({ id: ordered[0]!.id, amount: rest });
  }
  return parts;
}

/** One line for a player with several subscriptions: the whole debt, and the oldest unpaid one (else the latest). */
export function summarizeSubscriptions<
  T extends { outstandingBalance: Parameters<typeof money>[0] },
>(rowsByStart: T[]): { current: T | undefined; outstanding: number } {
  return {
    current: rowsByStart.find((r) => money(r.outstandingBalance) > 0) ?? rowsByStart.at(-1),
    outstanding: money(rowsByStart.reduce((n, r) => n + money(r.outstandingBalance), 0)),
  };
}
