-- Platform staff inside academies (migration 20261129100000, owner decision 2026-11-28).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
-- Usage: psql -v ON_ERROR_STOP=1 -v runtime_role=academy_runtime_ci -f phase3a2-fixtures.sql
--          -f platform-staff-boundaries.sql
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.ps_ctx(p_actor text, p_tenant text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', coalesce(p_actor, ''), false),
         set_config('app.current_actor_user_id', '', false),
         set_config('app.tenant_id', coalesce(p_tenant, ''), false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.ps_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE OR REPLACE FUNCTION pg_temp.ps_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
\set A '''00000000-0000-4000-8000-0000000000a1'''
\set SUPER_ADMIN '''00000000-0000-4000-8000-000000000002'''
\set PLAIN '''00000000-0000-4000-8000-000000000060'''
\set SUSPENDED_ADMIN '''00000000-0000-4000-8000-0000000000e9'''
\set HASH '''$argon2id$v=19$m=65536,t=3,p=4$synthetic'''

-- A suspended platform admin (set up by the admin role).
INSERT INTO public.users (id, email, name, password_hash, is_platform_super_admin, is_suspended, updated_at)
VALUES (:SUSPENDED_ADMIN, 'ps-suspended@example.test', 'PS Suspended', :HASH, true, true, now())
ON CONFLICT (id) DO NOTHING;

SET client_min_messages = notice;
SET ROLE :runtime_role;

-- A platform admin who is not a member creates accounts inside the academy they opened.
SELECT pg_temp.ps_ctx(:SUPER_ADMIN, :A);
SELECT public.tenant_provision_account('ps-coach@example.test', 'PS Coach', NULL, :HASH, 'COACH', NULL, NULL, NULL)::text
  AS ps_coach \gset
SELECT pg_temp.ps_check('PV-01 a platform admin creates a coach account in an academy they are not a member of',
  EXISTS (SELECT 1 FROM public.tenant_memberships m WHERE m.user_id = :'ps_coach'::uuid
            AND m.tenant_id = :A::uuid AND m.role = 'COACH' AND m.status = 'ACTIVE'));
SELECT public.tenant_provision_account('ps-owner@example.test', 'PS Owner', NULL, :HASH, 'OWNER', NULL, NULL, NULL)::text
  AS ps_owner \gset
SELECT pg_temp.ps_check('PV-02 platform staff may create an academy owner',
  EXISTS (SELECT 1 FROM public.tenant_memberships m WHERE m.user_id = :'ps_owner'::uuid AND m.role = 'OWNER'));

SELECT pg_temp.ps_fail('PV-03 platform staff pass the join-request link check (the request itself is unknown)',
  $$SELECT public.link_join_request_account('00000000-0000-4000-8000-00000000ffff', '00000000-0000-4000-8000-00000000fffe')$$,
  'REQUEST_NOT_LINKABLE');

-- Nobody else gains anything.
SELECT pg_temp.ps_ctx(:PLAIN, :A);
SELECT pg_temp.ps_fail('PV-04 an account with no role still cannot create accounts in an academy',
  $$SELECT public.tenant_provision_account('ps-x@example.test', 'X', NULL, '$argon2id$v=19$x', 'COACH', NULL, NULL, NULL)$$,
  'PROVISION_NOT_PERMITTED');
SELECT pg_temp.ps_fail('PV-05 nor link join requests',
  $$SELECT public.link_join_request_account('00000000-0000-4000-8000-00000000ffff', '00000000-0000-4000-8000-00000000fffe')$$,
  'LINK_NOT_PERMITTED');

SELECT pg_temp.ps_ctx(:SUSPENDED_ADMIN, :A);
SELECT pg_temp.ps_fail('PV-06 a suspended platform admin cannot',
  $$SELECT public.tenant_provision_account('ps-y@example.test', 'Y', NULL, '$argon2id$v=19$x', 'COACH', NULL, NULL, NULL)$$,
  'PROVISION_NOT_PERMITTED');

SELECT pg_temp.ps_check('PV-07 the helper is not callable by the runtime role directly',
  NOT has_function_privilege(current_user, 'public.is_active_platform_staff(uuid)', 'EXECUTE'));

-- The platform dashboard counts join requests of every academy.
SELECT pg_temp.ps_check('PV-08 platform staff read join requests through their own policy',
  EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'player_registration_requests'
            AND policyname = 'player_registration_requests_platform_super_admin'));

RESET ROLE;
\set QUIET off
