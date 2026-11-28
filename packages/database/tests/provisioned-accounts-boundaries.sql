-- Accounts created with a first password chosen by their creator (migration 20261128100000, owner decision 2026-11-28).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
-- Usage: psql -v ON_ERROR_STOP=1 -v runtime_role=academy_runtime_ci -f phase3a2-fixtures.sql
--          -f provisioned-accounts-boundaries.sql
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.pa_ctx(p_actor text, p_tenant text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', coalesce(p_actor, ''), false),
         set_config('app.current_actor_user_id', '', false),
         set_config('app.tenant_id', coalesce(p_tenant, ''), false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.pa_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE OR REPLACE FUNCTION pg_temp.pa_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
\set A '''00000000-0000-4000-8000-0000000000a1'''
\set B '''00000000-0000-4000-8000-0000000000b1'''
\set PLATFORM_OWNER '''00000000-0000-4000-8000-000000000001'''
\set SUPER_ADMIN '''00000000-0000-4000-8000-000000000002'''
\set OWNER_A '''00000000-0000-4000-8000-000000000010'''
\set COACH_A '''00000000-0000-4000-8000-000000000011'''
\set REVOKED_A '''00000000-0000-4000-8000-000000000012'''
\set MANAGER_B '''00000000-0000-4000-8000-000000000020'''
\set PLAIN '''00000000-0000-4000-8000-000000000060'''
\set HASH '''$argon2id$v=19$m=65536,t=3,p=4$synthetic'''

SET client_min_messages = notice;
SET ROLE :runtime_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- platform_provision_account
-- ---------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.pa_ctx(:PLATFORM_OWNER, NULL);
SELECT public.platform_provision_account('PA-SA@example.test', 'PA Super Admin', NULL, :HASH, 'SUPER_ADMIN')::text
  AS pa_sa \gset
SELECT pg_temp.pa_check('PA-01 the platform owner creates a super admin who must change the password',
  EXISTS (SELECT 1 FROM public.users u WHERE u.id = :'pa_sa'::uuid AND u.email = 'pa-sa@example.test'
            AND u.is_platform_super_admin AND NOT u.is_platform_owner AND u.must_reset_password
            AND u.password_hash = :HASH));

SELECT public.platform_provision_account('pa-co@example.test', 'PA Co-Owner', NULL, :HASH, 'PLATFORM_OWNER')::text
  AS pa_co \gset
SELECT pg_temp.pa_check('PA-02 a co-owner is an owner and a super admin',
  EXISTS (SELECT 1 FROM public.users u WHERE u.id = :'pa_co'::uuid
            AND u.is_platform_super_admin AND u.is_platform_owner AND u.must_reset_password));

SELECT pg_temp.pa_fail('PA-03 an address that already has an account is refused',
  $$SELECT public.platform_provision_account(' Owner@Example.test ', 'Again', NULL,
      '$argon2id$v=19$synthetic', 'NONE')$$, 'EMAIL_TAKEN');
SELECT pg_temp.pa_check('PA-03b the existing account is unchanged',
  (SELECT u.password_hash = '$argon2id$v=19$synthetic' AND NOT u.must_reset_password
   FROM public.users u WHERE u.email = 'owner@example.test'));

SELECT pg_temp.pa_fail('PA-04 a plain-text password is never stored',
  $$SELECT public.platform_provision_account('pa-plain@example.test', 'Plain', NULL, 'Secret#123', 'NONE')$$,
  'PASSWORD_HASH_INVALID');
SELECT pg_temp.pa_fail('PA-05 an unknown platform role is refused',
  $$SELECT public.platform_provision_account('pa-role@example.test', 'Role', NULL, '$argon2id$v=19$x', 'ROOT')$$,
  'ROLE_INVALID');

SELECT pg_temp.pa_ctx(:SUPER_ADMIN, NULL);
SELECT pg_temp.pa_fail('PA-06 a super admin cannot create platform administrators',
  $$SELECT public.platform_provision_account('pa-sa2@example.test', 'SA2', NULL, '$argon2id$v=19$x', 'SUPER_ADMIN')$$,
  'PLATFORM_OWNER_REQUIRED');
SELECT public.platform_provision_account('pa-member@example.test', 'PA Member', '0100', :HASH, 'NONE')::text
  AS pa_member \gset
SELECT pg_temp.pa_check('PA-07 a super admin creates a plain account (the academy membership is added separately)',
  EXISTS (SELECT 1 FROM public.users u WHERE u.id = :'pa_member'::uuid AND NOT u.is_platform_super_admin
            AND u.must_reset_password AND u.phone = '0100'));

SELECT pg_temp.pa_ctx(:PLAIN, NULL);
SELECT pg_temp.pa_fail('PA-08 a user who is not a platform admin cannot create accounts',
  $$SELECT public.platform_provision_account('pa-x@example.test', 'X', NULL, '$argon2id$v=19$x', 'NONE')$$,
  'PLATFORM_ADMIN_REQUIRED');

SELECT pg_temp.pa_fail('PA-09 the runtime role cannot call the internal insert function',
  $$SELECT public.insert_provisioned_user('pa-y@example.test', 'Y', NULL, '$argon2id$v=19$x', true, true)$$,
  'permission denied');

-- ---------------------------------------------------------------------------------------------------------------------
-- tenant_provision_account
-- ---------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.pa_ctx(:OWNER_A, :A);
SELECT public.tenant_provision_account('pa-coach@example.test', 'PA Coach', NULL, :HASH, 'COACH', NULL, NULL, NULL)::text
  AS pa_coach \gset
SELECT pg_temp.pa_check('PA-10 an academy owner creates a coach with an ACTIVE membership in that academy',
  EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.users u ON u.id = m.user_id
          WHERE m.user_id = :'pa_coach'::uuid AND m.tenant_id = :A::uuid AND m.role = 'COACH'
            AND m.status = 'ACTIVE' AND u.must_reset_password AND NOT u.is_platform_super_admin));

SELECT public.tenant_provision_account('pa-owner2@example.test', 'PA Owner 2', NULL, :HASH, 'OWNER', NULL, NULL, NULL)::text
  AS pa_owner2 \gset
SELECT pg_temp.pa_check('PA-11 an owner may create another owner',
  EXISTS (SELECT 1 FROM public.tenant_memberships m
          WHERE m.user_id = :'pa_owner2'::uuid AND m.tenant_id = :A::uuid AND m.role = 'OWNER'));

-- Records of this test only (earlier suites link the fixture records), created by staff without an account.
INSERT INTO public.players (id, tenant_id, first_name, last_name, date_of_birth, emergency_contact_name,
                            emergency_contact_phone, updated_at)
VALUES (gen_random_uuid(), :A, 'PA', 'Player', '2012-01-01', 'Contact', '000', now())
RETURNING id::text AS pa_player_record \gset
INSERT INTO public.guardians (id, tenant_id, player_id, first_name, last_name, phone, updated_at)
VALUES (gen_random_uuid(), :A, :'pa_player_record', 'PA', 'Guardian', '0111', now())
RETURNING id::text AS pa_guardian_record \gset

SELECT public.tenant_provision_account('pa-player@example.test', 'PA Player', NULL, :HASH, NULL, NULL,
  :'pa_player_record', NULL)::text AS pa_player \gset
SELECT pg_temp.pa_check('PA-12 the new account is linked to the player record, without a staff membership',
  EXISTS (SELECT 1 FROM public.players p WHERE p.id = :'pa_player_record'::uuid AND p.user_id = :'pa_player'::uuid)
  AND NOT EXISTS (SELECT 1 FROM public.tenant_memberships m WHERE m.user_id = :'pa_player'::uuid));

SELECT public.tenant_provision_account('pa-guardian@example.test', 'PA Guardian', '0111', :HASH, NULL, NULL, NULL,
  :'pa_guardian_record')::text AS pa_guardian \gset
SELECT pg_temp.pa_check('PA-13 the new account is linked to the guardian record',
  EXISTS (SELECT 1 FROM public.guardians g WHERE g.id = :'pa_guardian_record'::uuid
            AND g.user_id = :'pa_guardian'::uuid));
SELECT pg_temp.pa_fail('PA-13b a player record that already has an account is refused',
  format($$SELECT public.tenant_provision_account('pa-player2@example.test', 'P2', NULL, '$argon2id$v=19$x', NULL,
      NULL, %L, NULL)$$, :'pa_player_record'), 'RECORD_ALREADY_LINKED');

SELECT pg_temp.pa_fail('PA-14 a record that already has an account is refused (and no account is created)',
  $$SELECT public.tenant_provision_account('pa-taken@example.test', 'Taken', NULL, '$argon2id$v=19$x', NULL, NULL,
      NULL, '00000000-0000-4000-8000-00000000d001')$$, 'RECORD_ALREADY_LINKED');
SELECT pg_temp.pa_check('PA-14b no account was left behind',
  NOT EXISTS (SELECT 1 FROM public.users u WHERE u.email = 'pa-taken@example.test'));

SELECT pg_temp.pa_fail('PA-15 a record of another academy is not found',
  $$SELECT public.tenant_provision_account('pa-other@example.test', 'Other', NULL, '$argon2id$v=19$x', NULL, NULL,
      '00000000-0000-4000-8000-00000000f003', NULL)$$, 'RECORD_NOT_FOUND');
SELECT pg_temp.pa_fail('PA-16 an address that already has an account is refused',
  $$SELECT public.tenant_provision_account('a-coach@example.test', 'Again', NULL, '$argon2id$v=19$x', 'COACH', NULL,
      NULL, NULL)$$, 'EMAIL_TAKEN');
SELECT pg_temp.pa_fail('PA-17 nothing to create is refused',
  $$SELECT public.tenant_provision_account('pa-none@example.test', 'None', NULL, '$argon2id$v=19$x', NULL, NULL,
      NULL, NULL)$$, 'NOTHING_TO_PROVISION');
SELECT pg_temp.pa_fail('PA-18 a retired role is refused',
  $$SELECT public.tenant_provision_account('pa-viewer@example.test', 'Viewer', NULL, '$argon2id$v=19$x', 'VIEWER',
      NULL, NULL, NULL)$$, 'ROLE_INVALID');
SELECT pg_temp.pa_fail('PA-19 a branch of another academy is refused',
  $$SELECT public.tenant_provision_account('pa-branch@example.test', 'Branch', NULL, '$argon2id$v=19$x', 'COACH',
      gen_random_uuid(), NULL, NULL)$$, 'BRANCH_NOT_FOUND');

SELECT pg_temp.pa_ctx(:MANAGER_B, :B);
SELECT pg_temp.pa_fail('PA-20 a manager cannot create an owner (they would know its password)',
  $$SELECT public.tenant_provision_account('pa-b-owner@example.test', 'B Owner', NULL, '$argon2id$v=19$x', 'OWNER',
      NULL, NULL, NULL)$$, 'PROVISION_NOT_PERMITTED');
SELECT public.tenant_provision_account('pa-b-manager@example.test', 'B Manager 2', NULL, :HASH, 'MANAGER', NULL, NULL,
  NULL)::text AS pa_b_manager \gset
SELECT pg_temp.pa_check('PA-21 a manager creates a manager',
  EXISTS (SELECT 1 FROM public.tenant_memberships m
          WHERE m.user_id = :'pa_b_manager'::uuid AND m.tenant_id = :B::uuid AND m.role = 'MANAGER'));

SELECT pg_temp.pa_ctx(:COACH_A, :A);
SELECT pg_temp.pa_fail('PA-22 a coach cannot create accounts',
  $$SELECT public.tenant_provision_account('pa-c@example.test', 'C', NULL, '$argon2id$v=19$x', 'COACH', NULL, NULL,
      NULL)$$, 'PROVISION_NOT_PERMITTED');
SELECT pg_temp.pa_ctx(:REVOKED_A, :A);
SELECT pg_temp.pa_fail('PA-23 a revoked member cannot create accounts',
  $$SELECT public.tenant_provision_account('pa-r@example.test', 'R', NULL, '$argon2id$v=19$x', 'COACH', NULL, NULL,
      NULL)$$, 'PROVISION_NOT_PERMITTED');
SELECT pg_temp.pa_ctx(:OWNER_A, :B);
SELECT pg_temp.pa_fail('PA-24 an owner of A cannot create accounts in B',
  $$SELECT public.tenant_provision_account('pa-ab@example.test', 'AB', NULL, '$argon2id$v=19$x', 'COACH', NULL, NULL,
      NULL)$$, 'PROVISION_NOT_PERMITTED');
SELECT pg_temp.pa_ctx(:OWNER_A, NULL);
SELECT pg_temp.pa_fail('PA-25 the academy context is required',
  $$SELECT public.tenant_provision_account('pa-nc@example.test', 'NC', NULL, '$argon2id$v=19$x', 'COACH', NULL, NULL,
      NULL)$$, 'PROVISION_CONTEXT_REQUIRED');

-- The forced change is cleared by a real password change (existing trigger, migration 20261118120000).
RESET ROLE;
UPDATE public.users SET password_hash = '$argon2id$v=19$changed' WHERE id = :'pa_coach'::uuid;
SELECT pg_temp.pa_check('PA-26 changing the password clears must_reset_password',
  (SELECT NOT must_reset_password FROM public.users WHERE id = :'pa_coach'::uuid));

RESET ROLE;
SELECT pg_temp.pa_ctx(NULL, NULL);
