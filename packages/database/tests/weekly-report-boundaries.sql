-- Weekly academy report e-mail (migration 20261129120000, owner decision 2026-11-28).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.wr_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.wr_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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

-- An owner of the suspended academy (must not get the report).
INSERT INTO public.users (id, email, password_hash, name, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000f7', 'wr-suspended-owner@example.test', '$argon2id$v=19$synthetic', 'WR', now())
ON CONFLICT DO NOTHING;
INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, updated_at) VALUES
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000f7', 'OWNER', 'ACTIVE', now())
ON CONFLICT DO NOTHING;

SET client_min_messages = notice;
SET ROLE :runtime_role;
SELECT set_config('app.actor_user_id', '', false), set_config('app.tenant_id', '', false);

SELECT pg_temp.wr_check('WR-01 the job lists the active owner of an active academy',
  EXISTS (SELECT 1 FROM public.weekly_report_recipients()
          WHERE tenant_id = '00000000-0000-4000-8000-0000000000a1' AND email = 'a-owner@example.test'));
SELECT pg_temp.wr_check('WR-02 but no suspended academy and no coach',
  NOT EXISTS (SELECT 1 FROM public.weekly_report_recipients()
              WHERE tenant_id = '00000000-0000-4000-8000-0000000000c1' OR email = 'a-coach@example.test'));
SELECT pg_temp.wr_check('WR-03 a week is claimed once',
  public.claim_weekly_report('00000000-0000-4000-8000-0000000000a1', '2026-12-11')
  AND NOT public.claim_weekly_report('00000000-0000-4000-8000-0000000000a1', '2026-12-11')
  AND public.claim_weekly_report('00000000-0000-4000-8000-0000000000a1', '2026-12-18'));
SELECT pg_temp.wr_fail('WR-04 the runtime role cannot read the deliveries table directly',
  $$SELECT count(*) FROM public.academy_report_deliveries$$, 'permission denied');
SELECT pg_temp.wr_fail('WR-05 nor write it',
  $$INSERT INTO public.academy_report_deliveries (id, tenant_id, period_end) VALUES (gen_random_uuid(), '00000000-0000-4000-8000-0000000000b1', '2026-12-11')$$,
  'permission denied');

RESET ROLE;
\set QUIET off
