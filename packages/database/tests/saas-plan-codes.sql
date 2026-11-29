-- SaaS plans added by the platform with their own code (migration 20261129130000, owner decision 2026-11-29).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.sp_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.sp_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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
\set A '''00000000-0000-4000-8000-0000000000a1'''
\set SUPER_ADMIN '''00000000-0000-4000-8000-000000000002'''
\set PLAIN '''00000000-0000-4000-8000-000000000060'''

SET client_min_messages = notice;

SELECT pg_temp.sp_check('SP-01 the plan code is plain text now (the fixed SaaSPlanCode list is gone)',
  NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SaaSPlanCode')
  AND (SELECT data_type FROM information_schema.columns
       WHERE table_name = 'saas_plans' AND column_name = 'code') = 'text');

SET ROLE :runtime_role;

-- A platform admin adds a plan with a new code.
SELECT set_config('app.actor_user_id', :SUPER_ADMIN, false), set_config('app.tenant_id', '', false);
INSERT INTO public.saas_plans (id, code, name, price_monthly, price_yearly, updated_at)
VALUES (gen_random_uuid(), 'SP_SCHOOL', 'SP School', 300, 3000, now());
SELECT pg_temp.sp_check('SP-02 a platform admin adds a plan with its own code',
  EXISTS (SELECT 1 FROM public.saas_plans WHERE code = 'SP_SCHOOL'));
SELECT pg_temp.sp_fail('SP-03 a code outside the format is refused',
  $$INSERT INTO public.saas_plans (id, code, name, updated_at) VALUES (gen_random_uuid(), 'sp school', 'X', now())$$,
  'saas_plans_code_format');

-- A plain user cannot add plans.
SELECT set_config('app.actor_user_id', :PLAIN, false);
SELECT pg_temp.sp_fail('SP-04 a non-platform user cannot add a plan',
  $$INSERT INTO public.saas_plans (id, code, name, updated_at) VALUES (gen_random_uuid(), 'SP_HACK', 'X', now())$$,
  'row-level security');

RESET ROLE;
SELECT set_config('app.actor_user_id', '', false);

-- Subscriptions still point at an existing plan (foreign key kept).
SELECT pg_temp.sp_fail('SP-05 a subscription cannot name a plan that does not exist',
  $$INSERT INTO public.tenant_subscriptions (id, tenant_id, plan_code, renewal_date, updated_at)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'SP_NOPE', now(), now())
    ON CONFLICT (tenant_id) DO UPDATE SET plan_code = EXCLUDED.plan_code$$,
  'tenant_subscriptions_plan_code_fkey');
