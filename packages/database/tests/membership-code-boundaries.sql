-- Signing up with a membership code (migration 20270101090000, owner request 2027-01-01).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.mc_ctx(p_actor text, p_tenant text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', coalesce(p_actor, ''), false),
         set_config('app.current_actor_user_id', '', false),
         set_config('app.tenant_id', coalesce(p_tenant, ''), false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.mc_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.mc_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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
\set B '''00000000-0000-4000-8000-0000000000b1'''
\set OWNER_A '''00000000-0000-4000-8000-000000000010'''

INSERT INTO public.users (id, email, password_hash, name, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000c0001', 'mc-player@example.test', 'x', 'MC Player', now(), now()),
  ('00000000-0000-4000-8000-0000000c0002', 'mc-guardian@example.test', 'x', 'MC Guardian', now(), now()),
  ('00000000-0000-4000-8000-0000000c0003', 'mc-other@example.test', 'x', 'MC Other', now(), now());
\set P_USER '''00000000-0000-4000-8000-0000000c0001'''
\set G_USER '''00000000-0000-4000-8000-0000000c0002'''
\set X_USER '''00000000-0000-4000-8000-0000000c0003'''

SET client_min_messages = notice;
SET ROLE :runtime_role;

SELECT pg_temp.mc_ctx(:OWNER_A, :A);
INSERT INTO public.players (id, tenant_id, first_name, last_name, date_of_birth, emergency_contact_name,
                            emergency_contact_phone, updated_at)
VALUES ('00000000-0000-4000-8000-0000000c00a1', :A, 'MC', 'Kid', '2014-01-01', 'Dad', '+20 101 234 5678', now());
SELECT membership_number AS mc_code FROM public.players WHERE id = '00000000-0000-4000-8000-0000000c00a1' \gset
SELECT pg_temp.mc_check('MC-01 a new player gets a code', :'mc_code' ~ '^MEM-[0-9A-F]{8}$');
INSERT INTO public.guardians (id, tenant_id, player_id, first_name, last_name, phone, is_primary, updated_at)
VALUES ('00000000-0000-4000-8000-0000000c00b1', :A, '00000000-0000-4000-8000-0000000c00a1', 'MC', 'Dad',
        '01012345678', true, now());

SELECT pg_temp.mc_ctx(NULL, NULL);
SELECT pg_temp.mc_check('MC-02 nothing without an account',
  NOT EXISTS (SELECT 1 FROM public.membership_code_player(:A, :'mc_code')));
SELECT pg_temp.mc_ctx(:P_USER, NULL);
SELECT pg_temp.mc_check('MC-03 found however the code is typed',
  (SELECT count(*) = 1 AND bool_and(NOT has_account)
   FROM public.membership_code_player(:A, lower(replace(:'mc_code', '-', ' ')))));
SELECT pg_temp.mc_check('MC-04 not in another academy, and not by a part of the code',
  NOT EXISTS (SELECT 1 FROM public.membership_code_player(:B, :'mc_code'))
  AND NOT EXISTS (SELECT 1 FROM public.membership_code_player(:A, left(:'mc_code', 8)))
  AND NOT EXISTS (SELECT 1 FROM public.membership_code_player(:A, '')));

SELECT pg_temp.mc_check('MC-05 another phone links nothing',
  NOT EXISTS (SELECT 1 FROM public.redeem_membership_code(:A, :'mc_code', 'PLAYER', '1099999999'))
  AND NOT EXISTS (SELECT 1 FROM public.redeem_membership_code(:A, :'mc_code', 'PLAYER', NULL)));
SELECT pg_temp.mc_check('MC-06 the code and the phone link the player',
  (SELECT count(*) = 1 FROM public.redeem_membership_code(:A, :'mc_code', 'PLAYER', '1012345678')));
SELECT pg_temp.mc_check('MC-07 the account owns that record',
  (SELECT user_id = :P_USER::uuid FROM public.players WHERE id = '00000000-0000-4000-8000-0000000c00a1'));

SELECT pg_temp.mc_ctx(:X_USER, NULL);
SELECT pg_temp.mc_fail('MC-08 a second player account is refused',
  format('SELECT * FROM public.redeem_membership_code(%L, %L, ''PLAYER'', ''1012345678'')', :A, :'mc_code'),
  'RECORD_ALREADY_LINKED');

SELECT pg_temp.mc_ctx(:G_USER, NULL);
SELECT pg_temp.mc_check('MC-09 the guardian links to the record the academy has',
  (SELECT count(*) = 1 FROM public.redeem_membership_code(:A, :'mc_code', 'GUARDIAN', '1012345678')));
SELECT pg_temp.mc_check('MC-10 no second guardian takes it over',
  NOT EXISTS (SELECT 1 FROM public.redeem_membership_code(:A, :'mc_code', 'GUARDIAN', '1012345678')));
SELECT pg_temp.mc_ctx(:X_USER, NULL);
SELECT pg_temp.mc_check('MC-11 nor does another account',
  NOT EXISTS (SELECT 1 FROM public.redeem_membership_code(:A, :'mc_code', 'GUARDIAN', '1012345678')));

SELECT pg_temp.mc_ctx(:OWNER_A, :A);
SELECT pg_temp.mc_check('MC-12 the owner is told and both links are audited',
  (SELECT count(*) = 2 FROM public.app_notifications
   WHERE user_id = :OWNER_A AND title = 'Account linked by membership code')
  AND (SELECT count(*) = 2 FROM public.audit_logs WHERE action = 'ACCOUNT_LINKED_BY_MEMBERSHIP_CODE'));

RESET ROLE;
SELECT pg_temp.mc_ctx(NULL, NULL);
