import { randomUUID } from 'node:crypto';
import type { TenantTransactionClient } from '@academy/database';
import { money } from '../../common/money';
import { todayIn } from '../attendance/attendance-window';

/*
 * Automatic renewal of player subscriptions (owner decision 2026-12-30). Every billing period is a subscription row of
 * its own, so unpaid months add up, the oldest is settled first, and the finance page, the portal's dues and online
 * payment work on them unchanged. The player's latest row (by start date) is the one that renews, with the same plan,
 * fee and discount, attended or not, while the player is active. Two exceptions (same day): a player on the academy's
 * unified subscription renews with its current fee, and a change saved for one player starts with his next period.
 */

export const PERIOD_MONTHS: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 };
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
  plan: RenewalPlan | null;
  /** A change that starts with the next period. */
  nextPlanId?: string | null;
  nextFeeAmount?: Parameters<typeof money>[0] | null;
  nextPlan?: RenewalPlan | null;
}

interface RenewalPlan {
  billingPeriod: string;
  isDefault?: boolean;
  feeAmount?: Parameters<typeof money>[0];
}

/** What a subscription is read with to know how it renews. */
export const RENEWAL_INCLUDE = {
  plan: { select: { billingPeriod: true, isDefault: true, feeAmount: true } },
  nextPlan: { select: { billingPeriod: true, isDefault: true, feeAmount: true } },
} as const;

/** The columns of RenewableSubscription: reading whole academies this way costs half of reading whole rows. */
export const RENEWAL_SELECT = {
  id: true,
  playerId: true,
  planId: true,
  status: true,
  startDate: true,
  dueDate: true,
  renewalDate: true,
  feeAmount: true,
  discountAmount: true,
  paidAmount: true,
  outstandingBalance: true,
  nextPlanId: true,
  nextFeeAmount: true,
  ...RENEWAL_INCLUDE,
} as const;

/** The plan, fee and discount of the period after `latest`. */
export function nextTerms(latest: RenewableSubscription): {
  planId: string | null;
  plan: RenewalPlan | null;
  feeAmount: number;
  discountAmount: number;
} {
  const changed = latest.nextFeeAmount !== null && latest.nextFeeAmount !== undefined;
  const plan = changed ? (latest.nextPlan ?? null) : latest.plan;
  return {
    planId: changed ? (latest.nextPlanId ?? null) : latest.planId,
    plan,
    // The unified subscription's fee is the one set now, whatever it was when this period started.
    feeAmount: money(
      plan?.isDefault ? plan.feeAmount : changed ? latest.nextFeeAmount : latest.feeAmount,
    ),
    discountAmount: changed ? 0 : money(latest.discountAmount),
  };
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

/** The shortest billing period: a month that starts on the last days of January. */
export const SHORTEST_PERIOD_DAYS = 28;

/**
 * The subscriptions of the academy's active players, or of `playerIds`. With `startedBy`, only players with no
 * subscription starting after that day: most players have a running one and need no renewal check.
 */
async function activeSubscriptions(
  tx: TenantTransactionClient,
  tenantId: string,
  { playerIds, startedBy }: { playerIds?: string[]; startedBy?: Date },
): Promise<Map<string, RenewableSubscription[]>> {
  return groupByPlayer(
    await tx.playerSubscription.findMany({
      where: {
        tenantId,
        player: {
          status: 'ACTIVE',
          ...(startedBy ? { subscriptions: { none: { startDate: { gt: startedBy } } } } : {}),
        },
        ...(playerIds ? { playerId: { in: playerIds } } : {}),
      },
      select: RENEWAL_SELECT,
      orderBy: SUBSCRIPTION_ORDER,
    }),
  );
}

type NewSubscription = ReturnType<typeof newPeriod>['data'];

/**
 * Active players who have no subscription and attended: the unified one is theirs, from the first session each attended
 * (owner decision 2026-12-30).
 */
async function playersToEnroll(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId?: string,
): Promise<Array<{ playerId: string; startDate: Date }>> {
  const rows = await tx.$queryRaw<Array<{ player_id: string; first_day: Date }>>`
    SELECT r.player_id, MIN(s.session_date) AS first_day
    FROM attendance_records r
    JOIN attendance_sessions s ON s.tenant_id = r.tenant_id AND s.id = r.session_id
    JOIN players p ON p.tenant_id = r.tenant_id AND p.id = r.player_id
    WHERE r.tenant_id = ${tenantId}::uuid
      AND r.status IN ('PRESENT', 'LATE')
      AND p.status = 'ACTIVE'
      AND (${playerId ?? null}::uuid IS NULL OR r.player_id = ${playerId ?? null}::uuid)
      AND NOT EXISTS (
        SELECT 1 FROM player_subscriptions ps
        WHERE ps.tenant_id = r.tenant_id AND ps.player_id = r.player_id
      )
    GROUP BY r.player_id`;
  return rows.map((r) => ({ playerId: r.player_id, startDate: r.first_day }));
}

/**
 * Adds the periods that have started since each player's latest subscription, and gives the unified subscription (when
 * the academy has one) to players who attended without any. Runs before balances are read and from an hourly job. Safe
 * to repeat and to run at the same time from several places. Returns how many periods it added.
 */
export async function renewSubscriptions(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId?: string,
  now: Date = new Date(),
): Promise<number> {
  const today = await academyToday(tx, tenantId, now);
  const isDue = (rows: RenewableSubscription[]) => {
    const next = nextPeriodStart(rows);
    return next !== null && next <= today;
  };
  const unified = await tx.playerSubscriptionPlan.findFirst({
    where: { tenantId, isDefault: true },
    select: { id: true, billingPeriod: true, isDefault: true, feeAmount: true },
  });
  // A period is never shorter than SHORTEST_PERIOD_DAYS, so nobody with a later start can be due today.
  const read = await activeSubscriptions(tx, tenantId, {
    playerIds: playerId ? [playerId] : undefined,
    startedBy: new Date(today.getTime() - SHORTEST_PERIOD_DAYS * 24 * 60 * 60 * 1000),
  });
  const due = [...read].filter(([, rows]) => isDue(rows)).map(([id]) => id);
  const waiting = unified ? await playersToEnroll(tx, tenantId, playerId) : [];
  if (due.length === 0 && waiting.length === 0) return 0;

  // Read again under the lock: another request may have just added them.
  await lockRenewal(tx, tenantId);
  const players =
    due.length > 0
      ? await activeSubscriptions(tx, tenantId, { playerIds: due })
      : new Map<string, RenewableSubscription[]>();
  const enrolled =
    unified && waiting.length > 0 ? await playersToEnroll(tx, tenantId, playerId) : [];
  const created: NewSubscription[] = [];
  for (const { playerId: id, startDate } of enrolled) {
    const { data, row } = newPeriod(tenantId, id, startDate, {
      planId: unified!.id,
      plan: unified!,
      feeAmount: money(unified!.feeAmount),
      discountAmount: 0,
    });
    created.push(data);
    players.set(id, [row]);
  }

  for (const rows of players.values()) {
    for (let i = 0; i < MAX_PERIODS; i++) {
      const start = nextPeriodStart(rows);
      if (!start || start > today) break;
      const latest = rows.at(-1)!;
      const terms = nextTerms(latest);
      const fee = netFee(terms);
      const credit = await takeAdvance(tx, rows, fee);
      const { data, row } = newPeriod(
        tenantId,
        latest.playerId,
        start,
        terms,
        credit,
        anchorDay([...rows, { startDate: start }]),
      );
      created.push(data);
      rows.push(row);
    }
  }
  // One write for everyone: the first run after the unified fee is set may add months for the whole academy.
  if (created.length > 0) await tx.playerSubscription.createMany({ data: created });
  for (const { playerId: id } of enrolled) await applyEarlierPayments(tx, tenantId, id);
  return created.length;
}

/** Moves what was paid in advance on earlier periods, up to `fee`, to a new one: month after month until used up. */
export async function takeAdvance(
  tx: TenantTransactionClient,
  rows: RenewableSubscription[],
  fee: number,
): Promise<number> {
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
  return credit;
}

function newPeriod(
  tenantId: string,
  playerId: string,
  start: Date,
  terms: ReturnType<typeof nextTerms>,
  credit = 0,
  anchor = start.getUTCDate(),
): {
  data: Pick<RenewableSubscription, 'id' | 'playerId' | 'planId'> &
    Record<'startDate' | 'dueDate', Date> &
    Record<'feeAmount' | 'discountAmount' | 'paidAmount' | 'outstandingBalance', number> & {
      tenantId: string;
      status: 'ACTIVE' | 'PARTIAL' | 'OVERDUE';
      renewalDate: Date | null;
      notes: string;
    };
  row: RenewableSubscription;
} {
  const outstanding = money(netFee(terms) - credit);
  const months = PERIOD_MONTHS[terms.plan?.billingPeriod ?? 'MONTHLY'];
  const data = {
    id: randomUUID(),
    tenantId,
    playerId,
    planId: terms.planId,
    status: outstanding === 0 ? 'ACTIVE' : credit > 0 ? 'PARTIAL' : 'OVERDUE',
    startDate: start,
    dueDate: start,
    renewalDate: months ? addMonths(start, months, anchor) : null,
    feeAmount: terms.feeAmount,
    discountAmount: terms.discountAmount,
    paidAmount: credit,
    outstandingBalance: outstanding,
    notes: 'Renewed automatically',
  } as const;
  return { data, row: { ...data, plan: terms.plan } };
}

/** One change of the academy's subscriptions at a time: renewal, and setting the unified fee. */
export async function lockRenewal(tx: TenantTransactionClient, tenantId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`renewal|${tenantId}`}))`;
}

/** Today in the academy's time zone, as a date column holds it. */
export async function academyToday(
  tx: TenantTransactionClient,
  tenantId: string,
  now: Date = new Date(),
): Promise<Date> {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { timezone: true },
  });
  return new Date(`${todayIn(tenant?.timezone, now)}T00:00:00Z`);
}

/** Adds payment parts to the subscriptions they settle. */
export async function applyParts(
  tx: TenantTransactionClient,
  subscriptions: Array<{
    id: string;
    status?: string;
    paidAmount: Parameters<typeof money>[0];
    outstandingBalance: Parameters<typeof money>[0];
  }>,
  parts: Array<{ id: string; amount: number }>,
  paidAt: Date,
): Promise<void> {
  for (const part of parts) {
    const sub = subscriptions.find((s) => s.id === part.id)!;
    const outstanding = money(Math.max(0, money(sub.outstandingBalance) - part.amount));
    await tx.playerSubscription.update({
      where: { id: sub.id },
      data: {
        paidAmount: money(money(sub.paidAmount) + part.amount),
        outstandingBalance: outstanding,
        // A payment above what he owes never ends an exemption.
        status: outstanding > 0 ? 'PARTIAL' : sub.status === 'EXEMPT' ? 'EXEMPT' : 'ACTIVE',
        lastPaymentDate: paidAt,
      },
    });
  }
}

/**
 * Counts what a player paid before he had a subscription towards the ones he has just been given, so he is not asked
 * for it again.
 */
export async function applyEarlierPayments(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId: string,
): Promise<void> {
  const earlier = await tx.academyFinancialTransaction.findMany({
    where: {
      tenantId,
      playerId,
      subscriptionId: null,
      status: 'COMPLETED',
      type: 'MEMBERSHIP_FEE',
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, amount: true, createdAt: true },
  });
  for (const payment of earlier) {
    const subscriptions = await tx.playerSubscription.findMany({
      where: { tenantId, playerId },
      orderBy: SUBSCRIPTION_ORDER,
    });
    const parts = spreadPayment(money(payment.amount), subscriptions);
    if (parts.length === 0) return;
    await applyParts(tx, subscriptions, parts, payment.createdAt);
    await tx.academyFinancialTransaction.update({
      where: { id: payment.id },
      data: { subscriptionId: parts[0]!.id },
    });
  }
}

/** A player who comes back is not charged for the time he was stopped: his next period starts today. */
export async function resumeRenewal(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId: string,
  now: Date = new Date(),
): Promise<void> {
  const today = await academyToday(tx, tenantId, now);
  const rows = await tx.playerSubscription.findMany({
    where: { tenantId, playerId },
    include: RENEWAL_INCLUDE,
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
