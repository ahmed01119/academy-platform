-- Owner decisions 2026-12-30: one subscription fee for the whole academy, with a different one for some players.
--  1. "is_default" marks the plan that is the academy's unified subscription (at most one per academy). Players on it
--     renew with its current fee.
--  2. "next_plan_id" / "next_fee_amount": a change to one player's subscription that starts with his next period.
--
-- Additive: three columns and their constraints. No existing row is changed or deleted.

ALTER TABLE "player_subscription_plans" ADD COLUMN "is_default" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "player_subscription_plans_one_default" ON "player_subscription_plans"("tenant_id") WHERE "is_default";

ALTER TABLE "player_subscriptions" ADD COLUMN "next_plan_id" UUID;
ALTER TABLE "player_subscriptions" ADD COLUMN "next_fee_amount" DECIMAL(12,2);
ALTER TABLE "player_subscriptions" ADD CONSTRAINT "player_subscriptions_next_fee_check" CHECK ("next_fee_amount" > 0);
ALTER TABLE "player_subscriptions" ADD CONSTRAINT "player_subscriptions_next_plan_fkey"
  FOREIGN KEY ("tenant_id", "next_plan_id") REFERENCES "player_subscription_plans"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
