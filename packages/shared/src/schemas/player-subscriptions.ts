import { z } from 'zod';

/*
 * The academy's subscriptions (owner decisions 2026-12-30): one unified monthly fee for every player, and a different
 * subscription for some of them (a player training privately).
 */

const FeeSchema = z.number().positive().max(1_000_000).multipleOf(0.01);

/** A player's subscription: the academy's unified one, a plan, a monthly amount of his own, or none to pay (exempt). */
const SUBSCRIPTION_CHOICE = {
  unified: z.literal(true).optional(),
  planId: z.string().uuid().optional(),
  feeAmount: FeeSchema.optional(),
  exempt: z.literal(true).optional(),
};
const isOneChoice = (v: { unified?: true; planId?: string; feeAmount?: number; exempt?: true }) =>
  [v.unified, v.planId, v.feeAmount, v.exempt].filter((x) => x !== undefined).length === 1;
const CHOICE_MESSAGE =
  'Choose the unified subscription, a plan, an exemption, or enter the monthly amount';

export const SetPlayerSubscriptionRequestSchema = z
  .object(SUBSCRIPTION_CHOICE)
  .refine(isOneChoice, { message: CHOICE_MESSAGE });
export type SetPlayerSubscriptionRequest = z.infer<typeof SetPlayerSubscriptionRequestSchema>;

/** The same choice, sent from quick attendance. */
export const QuickSubscriptionRequestSchema = z
  .object({ playerId: z.string().uuid(), ...SUBSCRIPTION_CHOICE })
  .refine(isOneChoice, { message: CHOICE_MESSAGE });
export type QuickSubscriptionRequest = z.infer<typeof QuickSubscriptionRequestSchema>;

export const SetUnifiedSubscriptionRequestSchema = z.object({ feeAmount: FeeSchema });
export type SetUnifiedSubscriptionRequest = z.infer<typeof SetUnifiedSubscriptionRequestSchema>;

export const SubscriptionPlanChoiceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  billingPeriod: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']),
  feeAmount: z.number(),
});
export type SubscriptionPlanChoice = z.infer<typeof SubscriptionPlanChoiceSchema>;

export const PlayerSubscriptionStateSchema = z.object({
  playerId: z.string().uuid(),
  playerName: z.string(),
  /** NONE: no subscription yet (the unified one starts with the first session he attends). */
  kind: z.enum(['UNIFIED', 'SPECIAL', 'EXEMPT', 'NONE']),
  /** EXEMPT: the day from which he owes no subscription (what he owed before stays owed). */
  exemptFrom: z.string().nullable(),
  /** Net fee of his latest period; null when he has none. */
  feeAmount: z.number().nullable(),
  billingPeriod: z.enum(['PER_SESSION', 'MONTHLY', 'QUARTERLY', 'ANNUAL']).nullable(),
  outstanding: z.number(),
  unpaidCount: z.number(),
  unpaidSince: z.string().nullable(),
  /** When his next period starts, and its net fee; null when it does not renew. */
  next: z.object({ date: z.string(), feeAmount: z.number() }).nullable(),
});
export type PlayerSubscriptionState = z.infer<typeof PlayerSubscriptionStateSchema>;

export const SubscriptionSettingsSchema = z.object({
  /** Null until the academy sets one. */
  unifiedFee: z.number().nullable(),
  /** The first day of a new unified fee: changing it again corrects the unpaid months it was just given to. */
  canCorrectUnpaid: z.boolean(),
  plans: z.array(SubscriptionPlanChoiceSchema),
  /** Every active player. */
  players: z.array(PlayerSubscriptionStateSchema),
});
export type SubscriptionSettings = z.infer<typeof SubscriptionSettingsSchema>;

export const SetPlayerSubscriptionResponseSchema = z.object({
  /** The first day the saved subscription counts from. */
  startDate: z.string(),
  player: PlayerSubscriptionStateSchema,
});
export type SetPlayerSubscriptionResponse = z.infer<typeof SetPlayerSubscriptionResponseSchema>;
