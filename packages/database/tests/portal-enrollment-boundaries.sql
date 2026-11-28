-- Portals read the player's enrollment branch (migration 20261129110000, owner decision 2026-11-28).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.pe_ctx(p_actor text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', coalesce(p_actor, ''), false),
         set_config('app.current_actor_user_id', '', false),
         set_config('app.tenant_id', '', false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.pe_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;

-- Two branches of academy A; the linked player is enrolled in the first, another player in the second.
-- An account linked to nothing (earlier suites link the shared fixture accounts to records).
INSERT INTO public.users (id, email, password_hash, name, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000ee', 'pe-unlinked@example.test', '$argon2id$v=19$synthetic', 'PE Unlinked', now())
ON CONFLICT DO NOTHING;
INSERT INTO public.branches (id, tenant_id, code, name, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000a7', '00000000-0000-4000-8000-0000000000a1', 'PE1', 'PE Enrolled Branch', now()),
  ('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-0000000000a1', 'PE2', 'PE Other Branch', now())
ON CONFLICT DO NOTHING;
INSERT INTO public.player_enrollments (id, tenant_id, player_id, branch_id, status, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000e7', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000f001',
   '00000000-0000-4000-8000-0000000000a7', 'ACTIVE', now()),
  ('00000000-0000-4000-8000-0000000000e8', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000f002',
   '00000000-0000-4000-8000-0000000000a8', 'ACTIVE', now())
ON CONFLICT DO NOTHING;

SET client_min_messages = notice;
SET ROLE :runtime_role;

SELECT pg_temp.pe_ctx('00000000-0000-4000-8000-000000000040');
SELECT pg_temp.pe_check('PE-01 the player reads their own enrollment and its branch',
  (SELECT count(*) FROM public.player_enrollments) = 1
  AND EXISTS (SELECT 1 FROM public.branches WHERE name = 'PE Enrolled Branch'));
SELECT pg_temp.pe_check('PE-02 but not another player''s enrollment or branch',
  NOT EXISTS (SELECT 1 FROM public.player_enrollments WHERE player_id = '00000000-0000-4000-8000-00000000f002')
  AND NOT EXISTS (SELECT 1 FROM public.branches WHERE name = 'PE Other Branch'));

SELECT pg_temp.pe_ctx('00000000-0000-4000-8000-000000000042');
SELECT pg_temp.pe_check('PE-03 the linked guardian reads the child''s enrollment branch',
  EXISTS (SELECT 1 FROM public.branches WHERE name = 'PE Enrolled Branch')
  AND NOT EXISTS (SELECT 1 FROM public.branches WHERE name = 'PE Other Branch'));

SELECT pg_temp.pe_ctx('00000000-0000-4000-8000-0000000000ee');
SELECT pg_temp.pe_check('PE-04 an account with no link reads no enrollment and no branch',
  (SELECT count(*) FROM public.player_enrollments) = 0
  AND NOT EXISTS (SELECT 1 FROM public.branches WHERE name LIKE 'PE %'));

RESET ROLE;
\set QUIET off
