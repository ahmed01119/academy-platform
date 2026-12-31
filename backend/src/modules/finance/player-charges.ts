import type { TenantTransactionClient } from '@academy/database';
import type { PlayerChargeItem } from '@academy/shared';
import { money } from '../../common/money';

/** The repayments that count towards an expense on a player's account. */
export const REPAYMENTS = {
  where: { status: 'COMPLETED' as const },
  select: { amount: true },
};

/** An approved expense on a player's account (owner decision 2026-12-31). */
export const PLAYER_CHARGE_WHERE = {
  type: 'SESSION_EXPENSE' as const,
  status: 'COMPLETED' as const,
  chargedToPerson: true,
};

interface ChargeRow {
  id: string;
  createdAt: Date;
  notes: string | null;
  amount: Parameters<typeof money>[0];
  repayments: Array<{ amount: Parameters<typeof money>[0] }>;
}

export function repaidOf(row: Pick<ChargeRow, 'repayments'>): number {
  return money(row.repayments.reduce((n, r) => n + money(r.amount), 0));
}

/** What is owed is always added up from the ledger, so reversing a payment brings the debt back by itself. */
export function toPlayerCharge(row: ChargeRow): PlayerChargeItem {
  const repaid = repaidOf(row);
  return {
    id: row.id,
    date: row.createdAt.toISOString(),
    description: row.notes ?? '',
    amount: money(row.amount),
    repaid,
    outstanding: money(Math.max(0, money(row.amount) - repaid)),
  };
}

/** What each player still owes for expenses on his account; players who owe nothing are left out. */
export async function chargesOwed(
  tx: TenantTransactionClient,
  tenantId: string,
  playerId?: string,
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<Array<{ player_id: string; owed: Parameters<typeof money>[0] }>>`
    SELECT c.player_id, SUM(c.amount - COALESCE(p.paid, 0)) AS owed
    FROM academy_financial_transactions c
    LEFT JOIN LATERAL (
      SELECT SUM(r.amount) AS paid FROM academy_financial_transactions r
      WHERE r.tenant_id = c.tenant_id AND r.settles_transaction_id = c.id AND r.status = 'COMPLETED'
    ) p ON true
    WHERE c.tenant_id = ${tenantId}::uuid
      AND c.type = 'SESSION_EXPENSE' AND c.status = 'COMPLETED' AND c.charged_to_person
      AND c.player_id IS NOT NULL
      AND (${playerId ?? null}::uuid IS NULL OR c.player_id = ${playerId ?? null}::uuid)
    GROUP BY c.player_id
    HAVING SUM(c.amount - COALESCE(p.paid, 0)) > 0`;
  return new Map(rows.map((r) => [r.player_id, money(r.owed)]));
}
