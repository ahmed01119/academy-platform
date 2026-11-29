-- Platform staff create an academy with its owner (migration 20261129140000, owner decision 2026-11-29).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.ca_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.ca_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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
\set SUPER_ADMIN '''00000000-0000-4000-8000-000000000002'''
\set PLAIN '''00000000-0000-4000-8000-000000000060'''
\set HASH '''$argon2id$v=19$m=65536,t=3,p=4$synthetic'''

SET client_min_messages = notice;
SET ROLE :runtime_role;
SELECT set_config('app.actor_user_id', :SUPER_ADMIN, false), set_config('app.tenant_id', '', false);

-- The owner's account, then the academy (as the API does, in one transaction).
SELECT public.platform_provision_account('ca-owner@example.test', 'CA Owner', NULL, :HASH, 'NONE')::text AS ca_owner \gset
SELECT public.platform_create_academy(:'ca_owner'::uuid, 'CA Academy', 'ca-academy', '0100', 'CA@Example.test',
  'Giza', 'PRO')::text AS ca_tenant \gset
RESET ROLE;
SELECT pg_temp.ca_check('CA-01 the academy is active with a main branch',
  EXISTS (SELECT 1 FROM public.tenants WHERE id = :'ca_tenant'::uuid AND status = 'ACTIVE' AND slug = 'ca-academy'
          AND email = 'ca@example.test')
  AND EXISTS (SELECT 1 FROM public.branches WHERE tenant_id = :'ca_tenant'::uuid AND code = 'MAIN'));
SELECT pg_temp.ca_check('CA-02 the new account owns it',
  EXISTS (SELECT 1 FROM public.tenant_memberships WHERE tenant_id = :'ca_tenant'::uuid
          AND user_id = :'ca_owner'::uuid AND role = 'OWNER' AND status = 'ACTIVE'));
SELECT pg_temp.ca_check('CA-03 on the chosen plan, and the owner must change the first password',
  EXISTS (SELECT 1 FROM public.tenant_subscriptions WHERE tenant_id = :'ca_tenant'::uuid AND plan_code = 'PRO')
  AND (SELECT must_reset_password FROM public.users WHERE id = :'ca_owner'::uuid));

SET ROLE :runtime_role;
SELECT pg_temp.ca_fail('CA-04 a taken academy link is refused',
  format($$SELECT public.platform_create_academy(%L::uuid, 'Again', 'ca-academy', NULL, NULL, NULL, 'PRO')$$,
         :'ca_owner'),
  'ACADEMY_SLUG_TAKEN');
SELECT set_config('app.actor_user_id', :PLAIN, false);
SELECT pg_temp.ca_fail('CA-05 a non-platform user cannot create academies',
  format($$SELECT public.platform_create_academy(%L::uuid, 'Mine', 'ca-mine', NULL, NULL, NULL, 'PRO')$$,
         :'ca_owner'),
  'PLATFORM_ADMIN_REQUIRED');
RESET ROLE;
SELECT set_config('app.actor_user_id', '', false);
