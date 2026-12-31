-- Owner decisions 2026-12-31: an expense says who it is for (a player, a coach, an admin, the owner, or the academy) and
-- whether it is on that person's account; staff have an account of salaries, bonuses, deductions, expenses and money
-- received. Balances are always added up from the rows, so reversing one corrects them.
--
-- Additive: four nullable or defaulted columns and two tables. Existing rows are untouched.

CREATE TYPE "ExpenseParty" AS ENUM ('GENERAL', 'PLAYER', 'COACH', 'ADMIN', 'OWNER');
CREATE TYPE "StaffAccountEntryKind" AS ENUM ('SALARY', 'BONUS', 'DEDUCTION');

ALTER TABLE "academy_financial_transactions"
  ADD COLUMN "expense_party" "ExpenseParty",
  ADD COLUMN "staff_user_id" UUID,
  ADD COLUMN "charged_to_person" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "settles_transaction_id" UUID;
ALTER TABLE "academy_financial_transactions"
  ADD CONSTRAINT "academy_financial_transactions_staff_user_id_fkey" FOREIGN KEY ("staff_user_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "academy_financial_transactions_settles_fkey" FOREIGN KEY ("tenant_id", "settles_transaction_id")
    REFERENCES "academy_financial_transactions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "academy_fin_tx_charge_is_expense" CHECK (NOT "charged_to_person" OR "type" = 'SESSION_EXPENSE'),
  ADD CONSTRAINT "academy_fin_tx_staff_payment_person" CHECK ("type" <> 'STAFF_PAYMENT' OR "staff_user_id" IS NOT NULL),
  ADD CONSTRAINT "academy_fin_tx_repayment_settles"
    CHECK (("type" = 'EXPENSE_REPAYMENT') = ("settles_transaction_id" IS NOT NULL));
CREATE INDEX "academy_fin_tx_staff_user_idx" ON "academy_financial_transactions"("tenant_id", "staff_user_id");
CREATE INDEX "academy_fin_tx_settles_idx" ON "academy_financial_transactions"("tenant_id", "settles_transaction_id");

CREATE TABLE "staff_account_entries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "kind" "StaffAccountEntryKind" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "month" DATE,
  "note" TEXT,
  "recorded_by_user_id" UUID NOT NULL,
  "idempotency_key" TEXT,
  "voided_at" TIMESTAMPTZ(3),
  "voided_by_user_id" UUID,
  "void_reason" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "staff_account_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_account_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "staff_account_entries_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "staff_account_entries_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "staff_account_entries_voided_by_user_id_fkey" FOREIGN KEY ("voided_by_user_id")
    REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "staff_account_entries_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "staff_account_entries_salary_month"
    CHECK (("kind" = 'SALARY') <= ("month" IS NOT NULL AND extract(day FROM "month") = 1))
);
CREATE INDEX "staff_account_entries_tenant_id_user_id_created_at_idx"
  ON "staff_account_entries"("tenant_id", "user_id", "created_at");
-- A month's salary is recorded once.
CREATE UNIQUE INDEX "staff_account_entries_one_salary_a_month"
  ON "staff_account_entries"("tenant_id", "user_id", "month") WHERE "kind" = 'SALARY' AND "voided_at" IS NULL;

CREATE TABLE "staff_salaries" (
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "monthly_amount" DECIMAL(12,2) NOT NULL,
  "updated_by_user_id" UUID NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "staff_salaries_pkey" PRIMARY KEY ("tenant_id", "user_id"),
  CONSTRAINT "staff_salaries_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "staff_salaries_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "staff_salaries_amount_positive" CHECK ("monthly_amount" > 0)
);

-- Pay is private inside the academy too: the owner writes and sees everyone's, a member sees his own, platform staff
-- working in the academy see it and never write it.
CREATE FUNCTION public.current_user_owns_academy()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships m
    WHERE m.tenant_id = public.current_app_tenant_id() AND m.user_id = public.current_app_user_id()
      AND m.role = 'OWNER' AND m.status = 'ACTIVE'
  );
$$;
REVOKE ALL ON FUNCTION public.current_user_owns_academy() FROM PUBLIC;

ALTER TABLE "staff_account_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_account_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "staff_salaries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_salaries" FORCE ROW LEVEL SECURITY;

CREATE POLICY staff_account_entries_owner ON "staff_account_entries" FOR ALL
  USING ("tenant_id" = (SELECT public.current_app_tenant_id()) AND (SELECT public.current_user_owns_academy()));
CREATE POLICY staff_account_entries_read ON "staff_account_entries" FOR SELECT
  USING ("tenant_id" = (SELECT public.current_app_tenant_id())
         AND ("user_id" = (SELECT public.current_app_user_id()) OR (SELECT public.is_current_user_super_admin())));
CREATE POLICY staff_salaries_owner ON "staff_salaries" FOR ALL
  USING ("tenant_id" = (SELECT public.current_app_tenant_id()) AND (SELECT public.current_user_owns_academy()));
CREATE POLICY staff_salaries_read ON "staff_salaries" FOR SELECT
  USING ("tenant_id" = (SELECT public.current_app_tenant_id())
         AND ("user_id" = (SELECT public.current_app_user_id()) OR (SELECT public.is_current_user_super_admin())));

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON TABLE public.staff_account_entries, public.staff_salaries FROM %I', r);
    -- An entry is history: it is voided, never edited or deleted.
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.staff_account_entries TO %I', r);
    EXECUTE format('GRANT UPDATE (voided_at, voided_by_user_id, void_reason) ON TABLE public.staff_account_entries TO %I', r);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staff_salaries TO %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.current_user_owns_academy() TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration, after the API version that uses it is gone):
--   DROP TABLE public.staff_salaries, public.staff_account_entries; DROP FUNCTION public.current_user_owns_academy();
--   ALTER TABLE public.academy_financial_transactions DROP COLUMN expense_party, DROP COLUMN staff_user_id,
--     DROP COLUMN charged_to_person, DROP COLUMN settles_transaction_id;
--   DROP TYPE "StaffAccountEntryKind"; DROP TYPE "ExpenseParty"; (the two transaction types stay)
