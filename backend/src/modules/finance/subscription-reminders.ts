import type { TenantTransactionClient } from '@academy/database';
import { renewalNotification } from '@academy/shared';
import { money } from '../../common/money';
import type { FamilyNews } from '../notifications/family-notifications.service';
import {
  academyToday,
  groupByPlayer,
  netFee,
  nextPeriodStart,
  nextTerms,
  RENEWAL_SELECT,
  SHORTEST_PERIOD_DAYS,
  SUBSCRIPTION_ORDER,
  type RenewableSubscription,
} from './subscription-renewal';

/** How long before a new period its guardian hears about it. */
export const REMIND_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The next period of a player when it starts within REMIND_DAYS: its day and what will be asked for it (less what was
 * paid in advance). Null when nothing is due so soon, or it is already paid.
 */
export function renewalWithin(
  rowsByStart: RenewableSubscription[],
  today: Date,
): { start: Date; amount: number } | null {
  const start = nextPeriodStart(rowsByStart);
  if (!start || start <= today || start.getTime() > today.getTime() + REMIND_DAYS * DAY_MS) {
    return null;
  }
  const inAdvance = rowsByStart.reduce(
    (sum, row) =>
      money(row.outstandingBalance) > 0
        ? sum
        : sum + Math.max(0, money(row.paidAmount) - netFee(row)),
    0,
  );
  const amount = money(netFee(nextTerms(rowsByStart.at(-1)!)) - inAdvance);
  return amount > 0 ? { start, amount } : null;
}

/** The reminders of an academy's active players who have a guardian account. */
export async function upcomingRenewals(
  tx: TenantTransactionClient,
  tenantId: string,
  now: Date = new Date(),
): Promise<FamilyNews[]> {
  const today = await academyToday(tx, tenantId, now);
  // A player with a later start than this cannot renew within REMIND_DAYS.
  const latestStart = new Date(today.getTime() - (SHORTEST_PERIOD_DAYS - REMIND_DAYS) * DAY_MS);
  const rows = await tx.playerSubscription.findMany({
    where: {
      tenantId,
      player: {
        status: 'ACTIVE',
        guardians: { some: { userId: { not: null } } },
        subscriptions: { none: { startDate: { gt: latestStart } } },
      },
    },
    select: { ...RENEWAL_SELECT, player: { select: { firstName: true, lastName: true } } },
    orderBy: SUBSCRIPTION_ORDER,
  });
  if (rows.length === 0) return [];
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { currency: true },
  });
  const news: FamilyNews[] = [];
  for (const [playerId, own] of groupByPlayer(rows)) {
    const next = renewalWithin(own, today);
    if (!next) continue;
    const { firstName, lastName } = own[0]!.player;
    const date = next.start.toISOString().slice(0, 10);
    news.push({
      playerId,
      type: 'SUBSCRIPTION',
      key: `renewal:${playerId}:${date}`,
      ...renewalNotification({
        playerName: `${firstName} ${lastName}`.trim(),
        date,
        amount: next.amount,
        currency: tenant.currency,
      }),
    });
  }
  return news;
}
