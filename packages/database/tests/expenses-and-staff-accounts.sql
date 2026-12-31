-- Expenses and staff accounts (migration 20261231121000, owner decisions 2026-12-31).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.ex_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.ex_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ~* p_pattern THEN
      RAISE NOTICE 'PASS %', p_label;
      RETURN;
    END IF;
    RAISE EXCEPTION 'FAIL % - wrong error: % (expected /%/)', p_label, SQLERRM, p_pattern;
  END;
  RAISE EXCEPTION 'FAIL % - statement succeeded but must fail: %', p_label, p_sql;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.ex_id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid;
$$;
CREATE OR REPLACE FUNCTION pg_temp.ex_ctx(p_actor text, p_tenant text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', CASE WHEN p_actor = '' THEN '' ELSE pg_temp.ex_id(p_actor)::text END, false),
         set_config('app.tenant_id', CASE WHEN p_tenant = '' THEN '' ELSE pg_temp.ex_id(p_tenant)::text END, false);
$$;

-- Academy A: owner 851, admin 852, coach 853. Academy B: owner 854. 855 is a platform administrator.
INSERT INTO public.users (id, email, password_hash, name, is_platform_super_admin, updated_at)
SELECT pg_temp.ex_id(n::text), 'ex-' || n || '@example.test', '$argon2id$v=19$synthetic', 'EX ' || n, n = 855, now()
FROM generate_series(851, 855) n;
INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, updated_at)
SELECT gen_random_uuid(), pg_temp.ex_id(v.t), pg_temp.ex_id(v.u), v.r::public."TenantRole", 'ACTIVE', now()
FROM (VALUES ('a1', '851', 'OWNER'), ('a1', '852', 'MANAGER'), ('a1', '853', 'MANAGER'), ('b1', '854', 'OWNER')) v(t, u, r);

SET client_min_messages = notice;
SET ROLE :runtime_role;

SELECT pg_temp.ex_ctx('851', 'a1');
INSERT INTO public.staff_salaries (tenant_id, user_id, monthly_amount, updated_by_user_id, updated_at)
  VALUES (pg_temp.ex_id('a1'), pg_temp.ex_id('852'), 5000, pg_temp.ex_id('851'), now()),
         (pg_temp.ex_id('a1'), pg_temp.ex_id('853'), 3000, pg_temp.ex_id('851'), now());
INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, month, recorded_by_user_id)
  VALUES (pg_temp.ex_id('861'), pg_temp.ex_id('a1'), pg_temp.ex_id('852'), 'SALARY', 5000, '2026-12-01', pg_temp.ex_id('851')),
         (pg_temp.ex_id('862'), pg_temp.ex_id('a1'), pg_temp.ex_id('853'), 'SALARY', 3000, '2026-12-01', pg_temp.ex_id('851'));
SELECT pg_temp.ex_check('EX-01 the owner writes and sees everyone''s pay',
  (SELECT count(*) FROM public.staff_account_entries WHERE id IN (pg_temp.ex_id('861'), pg_temp.ex_id('862'))) = 2);
SELECT pg_temp.ex_fail('EX-02 a month''s salary is recorded once',
  $$INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, month, recorded_by_user_id)
    VALUES (gen_random_uuid(), pg_temp.ex_id('a1'), pg_temp.ex_id('852'), 'SALARY', 1, '2026-12-01', pg_temp.ex_id('851'))$$,
  'one_salary_a_month');
SELECT pg_temp.ex_fail('EX-03 a salary names its month',
  $$INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, recorded_by_user_id)
    VALUES (gen_random_uuid(), pg_temp.ex_id('a1'), pg_temp.ex_id('852'), 'SALARY', 1, pg_temp.ex_id('851'))$$,
  'salary_month');
SELECT pg_temp.ex_fail('EX-04 an amount is never changed',
  $$UPDATE public.staff_account_entries SET amount = 1$$, 'permission denied');
SELECT pg_temp.ex_fail('EX-05 nor an entry deleted',
  $$DELETE FROM public.staff_account_entries$$, 'permission denied');
SELECT pg_temp.ex_fail('EX-06 not in another academy',
  $$INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, recorded_by_user_id)
    VALUES (gen_random_uuid(), pg_temp.ex_id('b1'), pg_temp.ex_id('854'), 'BONUS', 1, pg_temp.ex_id('851'))$$,
  'row-level security');

SELECT pg_temp.ex_ctx('853', 'a1');
SELECT pg_temp.ex_check('EX-07 a member of staff sees his own pay only',
  (SELECT string_agg(amount::text, ',') FROM public.staff_account_entries) = '3000.00'
  AND (SELECT string_agg(monthly_amount::text, ',') FROM public.staff_salaries) = '3000.00');
SELECT pg_temp.ex_fail('EX-08 and cannot give himself a bonus',
  $$INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, recorded_by_user_id)
    VALUES (gen_random_uuid(), pg_temp.ex_id('a1'), pg_temp.ex_id('853'), 'BONUS', 1, pg_temp.ex_id('853'))$$,
  'row-level security');
UPDATE public.staff_salaries SET monthly_amount = 9000;
UPDATE public.staff_account_entries SET voided_at = now();
SELECT pg_temp.ex_ctx('852', 'a1');
UPDATE public.staff_salaries SET monthly_amount = 9000;
SELECT pg_temp.ex_ctx('851', 'a1');
SELECT pg_temp.ex_check('EX-09 nor raise his salary or void an entry; an admin neither',
  (SELECT string_agg(monthly_amount::text, ',' ORDER BY monthly_amount) FROM public.staff_salaries) = '3000.00,5000.00'
  AND NOT EXISTS (SELECT 1 FROM public.staff_account_entries WHERE voided_at IS NOT NULL));

SELECT pg_temp.ex_ctx('854', 'b1');
SELECT pg_temp.ex_check('EX-10 another academy sees nothing',
  NOT EXISTS (SELECT 1 FROM public.staff_account_entries) AND NOT EXISTS (SELECT 1 FROM public.staff_salaries));
SELECT pg_temp.ex_ctx('851', 'b1');
SELECT pg_temp.ex_check('EX-11 owning one academy opens no other',
  NOT public.current_user_owns_academy() AND NOT EXISTS (SELECT 1 FROM public.staff_account_entries));

SELECT pg_temp.ex_ctx('855', 'a1');
SELECT pg_temp.ex_check('EX-12 platform staff see the academy''s pay',
  (SELECT count(*) FROM public.staff_account_entries) = 2);
SELECT pg_temp.ex_fail('EX-13 and never write it',
  $$INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, recorded_by_user_id)
    VALUES (gen_random_uuid(), pg_temp.ex_id('a1'), pg_temp.ex_id('853'), 'BONUS', 1, pg_temp.ex_id('855'))$$,
  'row-level security');

SELECT pg_temp.ex_ctx('851', 'a1');
UPDATE public.staff_account_entries SET voided_at = now(), voided_by_user_id = pg_temp.ex_id('851'), void_reason = 'mistake'
  WHERE id = pg_temp.ex_id('861');
INSERT INTO public.staff_account_entries (id, tenant_id, user_id, kind, amount, month, recorded_by_user_id)
  VALUES (pg_temp.ex_id('863'), pg_temp.ex_id('a1'), pg_temp.ex_id('852'), 'SALARY', 5500, '2026-12-01', pg_temp.ex_id('851'));
SELECT pg_temp.ex_check('EX-14 after voiding it the month''s salary is recorded again',
  (SELECT amount FROM public.staff_account_entries WHERE voided_at IS NULL AND user_id = pg_temp.ex_id('852')) = 5500);

-- The ledger's own rules.
SELECT pg_temp.ex_fail('EX-15 only an expense can be on a person''s account',
  $$INSERT INTO public.academy_financial_transactions (id, tenant_id, branch_id, recorded_by_user_id, type, amount, charged_to_person, updated_at)
    SELECT gen_random_uuid(), b.tenant_id, b.id, pg_temp.ex_id('851'), 'MEMBERSHIP_FEE', 1, true, now() FROM public.branches b LIMIT 1$$,
  'charge_is_expense');
SELECT pg_temp.ex_fail('EX-16 pay names who received it',
  $$INSERT INTO public.academy_financial_transactions (id, tenant_id, branch_id, recorded_by_user_id, type, amount, updated_at)
    SELECT gen_random_uuid(), b.tenant_id, b.id, pg_temp.ex_id('851'), 'STAFF_PAYMENT', 1, now() FROM public.branches b LIMIT 1$$,
  'staff_payment_person');
SELECT pg_temp.ex_fail('EX-17 a repayment names its expense',
  $$INSERT INTO public.academy_financial_transactions (id, tenant_id, branch_id, recorded_by_user_id, type, amount, updated_at)
    SELECT gen_random_uuid(), b.tenant_id, b.id, pg_temp.ex_id('851'), 'EXPENSE_REPAYMENT', 1, now() FROM public.branches b LIMIT 1$$,
  'repayment_settles');

RESET ROLE;
-- Leave nothing for the next suites (they share this session).
SELECT set_config('app.actor_user_id', '', false), set_config('app.tenant_id', '', false);
DELETE FROM public.staff_account_entries WHERE tenant_id = pg_temp.ex_id('a1');
DELETE FROM public.staff_salaries WHERE tenant_id = pg_temp.ex_id('a1');
DELETE FROM public.tenant_memberships WHERE user_id BETWEEN pg_temp.ex_id('851') AND pg_temp.ex_id('855');
DELETE FROM public.users WHERE id BETWEEN pg_temp.ex_id('851') AND pg_temp.ex_id('855');
