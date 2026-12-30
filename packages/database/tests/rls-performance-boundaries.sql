-- Row security evaluated once per statement (migration 20261230130000): the portals still show each person exactly
-- their own rows, across academies, and no policy goes back to the forms that scanned every academy.
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.rp_ctx(p_actor text, p_tenant text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', p_actor, false), set_config('app.current_actor_user_id', p_actor, false),
         set_config('app.tenant_id', p_tenant, false), set_config('app.current_tenant_id', p_tenant, false),
         set_config('app.auth_context', '', false);
$$;
-- The rows of this file (ids ending in 9xx) the current user sees in a table, by the end of their id.
CREATE OR REPLACE FUNCTION pg_temp.rp_sees(p_table text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE format($q$SELECT coalesce(string_agg(right(id::text, 3), ',' ORDER BY id), '-') FROM public.%I
                    WHERE id::text LIKE '00000000-0000-4000-8000-0000000009%%'$q$, p_table) INTO v;
  RETURN v;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.rp_check(p_label text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN
    RAISE EXCEPTION 'FAIL % - got [%], expected [%]', p_label, p_got, p_want;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.rp_changes(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n::text;
END;
$$;

-- Academies A and B. 901 plays in A and is a guardian of a child in B; 902 is a guardian of a child in each (the one in B has no group);
-- 903 coaches in A and has a child in B; 904 is linked to nobody. Player 916 of A belongs to someone else.
INSERT INTO public.users (id, email, password_hash, name, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || n)::uuid, 'rp-' || n || '@example.test', '$argon2id$v=19$synthetic', 'RP ' || n, now()
FROM generate_series(901, 904) n;
INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000905', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000903', 'COACH', 'ACTIVE', now());
INSERT INTO public.branches (id, tenant_id, code, name, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, 'RP' || v.n, 'RP ' || v.n, now()
FROM (VALUES (921, 'a1'), (922, 'a1'), (923, 'b1'), (924, 'b1')) v(n, t);
INSERT INTO public.players (id, tenant_id, first_name, last_name, date_of_birth, emergency_contact_name, emergency_contact_phone, user_id, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, 'RP', v.n::text, '2012-01-01', 'Contact', '000',
       ('00000000-0000-4000-8000-000000000' || v.u)::uuid, now()
FROM (VALUES (911, 'a1', '901'), (912, 'a1', NULL), (913, 'b1', NULL), (914, 'b1', NULL), (915, 'b1', NULL), (916, 'a1', NULL)) v(n, t, u);
INSERT INTO public.guardians (id, tenant_id, player_id, first_name, last_name, phone, user_id, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.p)::uuid,
       'RP', 'Guardian', '000', ('00000000-0000-4000-8000-000000000' || v.u)::uuid, now()
FROM (VALUES (917, 'a1', 912, 902), (918, 'b1', 914, 902), (919, 'b1', 915, 903), (920, 'b1', 913, 901)) v(n, t, p, u);
INSERT INTO public.training_groups (id, tenant_id, branch_id, name, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.b)::uuid, 'RP ' || v.n, now()
FROM (VALUES (931, 'a1', 921), (932, 'a1', 921), (933, 'a1', 922), (934, 'b1', 923)) v(n, t, b);
INSERT INTO public.group_members (id, tenant_id, group_id, player_id, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.g)::uuid,
       ('00000000-0000-4000-8000-000000000' || v.p)::uuid, now()
FROM (VALUES (941, 'a1', 931, 911), (942, 'a1', 932, 912), (943, 'b1', 934, 913), (944, 'b1', 934, 915), (946, 'a1', 933, 916)) v(n, t, g, p);
INSERT INTO public.training_schedules (id, tenant_id, group_id, day_of_week, start_time, end_time, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.g)::uuid,
       1, '17:00', '18:00', now()
FROM (VALUES (951, 'a1', 931), (952, 'a1', 932), (953, 'a1', 933), (954, 'b1', 934)) v(n, t, g);
INSERT INTO public.player_enrollments (id, tenant_id, player_id, branch_id, status, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.p)::uuid,
       ('00000000-0000-4000-8000-000000000' || v.b)::uuid, 'ACTIVE', now()
FROM (VALUES (961, 'a1', 911, 921), (962, 'a1', 912, 921), (963, 'b1', 913, 923), (964, 'b1', 914, 924), (965, 'b1', 915, 923), (966, 'a1', 916, 922)) v(n, t, p, b);
-- Session 973 belongs to a group 901 is not in, but he has a record in it (he trained there once).
INSERT INTO public.attendance_sessions (id, tenant_id, branch_id, group_id, group_name, session_date, start_time, end_time, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.b)::uuid,
       ('00000000-0000-4000-8000-000000000' || v.g)::uuid, 'RP', DATE '2026-12-01', '17:00', '18:00', now()
FROM (VALUES (971, 'a1', 921, 931), (972, 'a1', 921, 932), (973, 'a1', 922, 933), (974, 'b1', 923, 934), (975, 'a1', 922, 933)) v(n, t, b, g);
INSERT INTO public.attendance_records (id, tenant_id, session_id, player_id, status, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.s)::uuid,
       ('00000000-0000-4000-8000-000000000' || v.p)::uuid, 'PRESENT', now()
FROM (VALUES (981, 'a1', 971, 911), (982, 'a1', 972, 912), (983, 'a1', 973, 911), (984, 'b1', 974, 913), (985, 'b1', 974, 915), (986, 'a1', 975, 916)) v(n, t, s, p);
INSERT INTO public.player_evaluations (id, tenant_id, player_id, evaluator_user_id, technical_score, tactical_score, physical_score, behavioral_score, overall_score, is_published, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.p)::uuid,
       '00000000-0000-4000-8000-000000000903', 8, 8, 8, 8, 8, v.pub, now()
FROM (VALUES (991, 'a1', 911, true), (992, 'a1', 911, false), (993, 'b1', 914, true), (994, 'a1', 916, true)) v(n, t, p, pub);
INSERT INTO public.player_subscriptions (id, tenant_id, player_id, fee_amount, due_date, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.p)::uuid,
       500, DATE '2026-12-01', now()
FROM (VALUES (995, 'a1', 911), (996, 'b1', 914), (997, 'a1', 916)) v(n, t, p);
-- 928 is an expense of the academy: no player.
INSERT INTO public.academy_financial_transactions (id, tenant_id, branch_id, player_id, recorded_by_user_id, type, amount, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.b)::uuid,
       ('00000000-0000-4000-8000-000000000' || v.p)::uuid, '00000000-0000-4000-8000-000000000903', v.k::public."FinancialTransactionType", 500, now()
FROM (VALUES (925, 'a1', 921, '911', 'MEMBERSHIP_FEE'), (926, 'b1', 924, '914', 'MEMBERSHIP_FEE'), (927, 'a1', 922, '916', 'MEMBERSHIP_FEE'), (928, 'a1', 921, NULL, 'SESSION_EXPENSE')) v(n, t, b, p, k);
INSERT INTO public.player_subscription_plans (id, tenant_id, name, fee_amount, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000935', '00000000-0000-4000-8000-0000000000a1', 'RP plan', 500, now());

SET client_min_messages = notice;
SET ROLE :runtime_role;

-- A player of A who follows a child in B.
SELECT pg_temp.rp_ctx('00000000-0000-4000-8000-000000000901');
SELECT pg_temp.rp_check('RP-01 player: himself and the child, in both academies', pg_temp.rp_sees('players'), '911,913');
SELECT pg_temp.rp_check('RP-02 player: own memberships, not team mates', pg_temp.rp_sees('group_members'), '941,943');
SELECT pg_temp.rp_check('RP-03 player: own groups', pg_temp.rp_sees('training_groups'), '931,934');
SELECT pg_temp.rp_check('RP-04 player: timetable of own groups', pg_temp.rp_sees('training_schedules'), '951,954');
SELECT pg_temp.rp_check('RP-05 player: own attendance only', pg_temp.rp_sees('attendance_records'), '981,983,984');
SELECT pg_temp.rp_check('RP-06 player: sessions of own groups, and one attended elsewhere',
  pg_temp.rp_sees('attendance_sessions'), '971,973,974');
SELECT pg_temp.rp_check('RP-07 player: published evaluations only', pg_temp.rp_sees('player_evaluations'), '991');
SELECT pg_temp.rp_check('RP-08 player: own enrollments', pg_temp.rp_sees('player_enrollments'), '961,963');
SELECT pg_temp.rp_check('RP-09 player: own branches', pg_temp.rp_sees('branches'), '921,923');
SELECT pg_temp.rp_check('RP-10 player: own subscriptions', pg_temp.rp_sees('player_subscriptions'), '995');
SELECT pg_temp.rp_check('RP-10b player: own payments, never others or expenses', pg_temp.rp_sees('academy_financial_transactions'), '925');
SELECT pg_temp.rp_check('RP-10c player: no plans of the academy', pg_temp.rp_sees('player_subscription_plans'), '-');
SELECT pg_temp.rp_check('RP-11 player: changes no attendance',
  pg_temp.rp_changes($$UPDATE public.attendance_records SET status = 'ABSENT' WHERE id::text LIKE '%0000009%'$$), '0');
SELECT pg_temp.rp_check('RP-12 player: changes no session',
  pg_temp.rp_changes($$UPDATE public.attendance_sessions SET group_name = 'x' WHERE id::text LIKE '%0000009%'$$), '0');
SELECT pg_temp.rp_check('RP-13 player: deletes no group membership',
  pg_temp.rp_changes($$DELETE FROM public.group_members WHERE id::text LIKE '%0000009%'$$), '0');

-- A guardian with a child in each academy.
SELECT pg_temp.rp_ctx('00000000-0000-4000-8000-000000000902');
SELECT pg_temp.rp_check('RP-14 guardian: the children only', pg_temp.rp_sees('players'), '912,914');
SELECT pg_temp.rp_check('RP-15 guardian: groups of the children', pg_temp.rp_sees('training_groups'), '932');
SELECT pg_temp.rp_check('RP-16 guardian: attendance of the children', pg_temp.rp_sees('attendance_records'), '982');
SELECT pg_temp.rp_check('RP-17 guardian: sessions of the children', pg_temp.rp_sees('attendance_sessions'), '972');
SELECT pg_temp.rp_check('RP-18 guardian: evaluations of the children', pg_temp.rp_sees('player_evaluations'), '993');
SELECT pg_temp.rp_check('RP-19 guardian: branches, also of a child without a group', pg_temp.rp_sees('branches'), '921,924');
SELECT pg_temp.rp_check('RP-20 guardian: subscriptions of the children', pg_temp.rp_sees('player_subscriptions'), '996');
SELECT pg_temp.rp_check('RP-20b guardian: payments of the children only', pg_temp.rp_sees('academy_financial_transactions'), '926');

-- Staff of A with a child in B: the academy of the request, plus the own child, and nothing else of B.
SELECT pg_temp.rp_ctx('00000000-0000-4000-8000-000000000903', '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.rp_check('RP-21 staff of A: players of A and the own child', pg_temp.rp_sees('players'), '911,912,915,916');
SELECT pg_temp.rp_check('RP-22 staff of A: groups of A and the child''s', pg_temp.rp_sees('training_groups'), '931,932,933,934');
SELECT pg_temp.rp_check('RP-23 staff of A: records of A and the child''s, not a team mate''s',
  pg_temp.rp_sees('attendance_records'), '981,982,983,985,986');
SELECT pg_temp.rp_check('RP-24 staff of A: evaluations of A, not of B', pg_temp.rp_sees('player_evaluations'), '991,992,994');
SELECT pg_temp.rp_check('RP-25 staff of A: money of A, not of B', pg_temp.rp_sees('player_subscriptions'), '995,997');
SELECT pg_temp.rp_check('RP-25b staff of A: payments and expenses of A', pg_temp.rp_sees('academy_financial_transactions'), '925,927,928');
SELECT pg_temp.rp_check('RP-26 staff of A: changes nothing in B',
  pg_temp.rp_changes($$UPDATE public.attendance_records SET status = 'ABSENT'
                       WHERE tenant_id = '00000000-0000-4000-8000-0000000000b1'$$), '0');

-- The manager of B.
SELECT pg_temp.rp_ctx('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-0000000000b1');
SELECT pg_temp.rp_check('RP-27 manager of B: players of B only', pg_temp.rp_sees('players'), '913,914,915');
SELECT pg_temp.rp_check('RP-28 manager of B: sessions of B only', pg_temp.rp_sees('attendance_sessions'), '974');
SELECT pg_temp.rp_check('RP-29 manager of B: money of B only', pg_temp.rp_sees('player_subscriptions'), '996');

-- Somebody linked to nobody, and no context at all.
SELECT pg_temp.rp_ctx('00000000-0000-4000-8000-000000000904');
SELECT pg_temp.rp_check('RP-30 no link: nothing in ' || t, pg_temp.rp_sees(t), '-')
FROM unnest(ARRAY['players', 'guardians', 'group_members', 'training_groups', 'training_schedules', 'attendance_sessions',
                  'attendance_records', 'player_evaluations', 'player_enrollments', 'player_subscriptions', 'branches']) t;
SELECT pg_temp.rp_ctx('');
SELECT pg_temp.rp_check('RP-31 no context: nothing in ' || t, pg_temp.rp_sees(t), '-')
FROM unnest(ARRAY['players', 'guardians', 'group_members', 'training_groups', 'training_schedules', 'attendance_sessions',
                  'attendance_records', 'player_evaluations', 'player_enrollments', 'player_subscriptions', 'branches']) t;

-- A platform admin.
SELECT pg_temp.rp_ctx('00000000-0000-4000-8000-000000000002');
SELECT pg_temp.rp_check('RP-32 platform admin: players of every academy', pg_temp.rp_sees('players'), '911,912,913,914,915,916');

RESET ROLE;

-- The form of the policies, so a later one does not slow every academy down again.
SELECT pg_temp.rp_check('RP-33 context functions run once per statement: wrap them in (SELECT ...)',
  coalesce((SELECT string_agg(tablename || '.' || policyname, ', ' ORDER BY tablename, policyname)
            FROM pg_policies
            WHERE schemaname = 'public'
              AND regexp_replace(qual, 'SELECT \(*(NULLIF\()?(current_app_\w+|is_current_user_super_admin|current_setting)\(', '', 'g')
                  ~ '(current_app_\w+|is_current_user_super_admin|current_setting)\('), '-'), '-');
SELECT pg_temp.rp_check('RP-34 no policy reads a whole other table',
  coalesce((SELECT string_agg(tablename || '.' || policyname, ', ' ORDER BY tablename, policyname)
            FROM pg_policies WHERE schemaname = 'public' AND qual ~ 'FROM \w+( \w+)?\)'), '-'), '-');
SELECT pg_temp.rp_check('RP-35 the portal helpers run with the caller''s rights',
  (SELECT string_agg(proname || ':' || prosecdef::text || ':' || provolatile::text, ',' ORDER BY proname)
   FROM pg_proc WHERE proname IN ('current_app_player_ids', 'current_app_portal_group_ids')),
  'current_app_player_ids:false:s,current_app_portal_group_ids:false:s');

-- Who is asking, in one call (migration 20261230150000): exactly the user's own row and active memberships.
SET ROLE :runtime_role;
SELECT pg_temp.rp_ctx('');
SELECT pg_temp.rp_check('RP-36 a coach: own account, own academy, guardian of a child elsewhere',
  (SELECT concat_ws('|', i->>'email', jsonb_array_length(i->'memberships'), i->'memberships'->0->>'role',
                    right(i->'memberships'->0->>'tenantId', 2), right(i->'memberships'->0->'tenant'->>'id', 2),
                    i->>'hasPlayerProfile', i->>'hasGuardianProfile')
   FROM public.request_identity('00000000-0000-4000-8000-000000000903') i),
  'rp-903@example.test|1|COACH|a1|a1|false|true');
SELECT pg_temp.rp_check('RP-37 a player: no membership of anyone else',
  (SELECT concat_ws('|', i->>'email', i->>'memberships', i->>'hasPlayerProfile')
   FROM public.request_identity('00000000-0000-4000-8000-000000000901') i),
  'rp-901@example.test|[]|true');
SELECT pg_temp.rp_check('RP-38 never the password hash',
  (SELECT (i::text ~* 'argon2|password_?hash')::text FROM public.request_identity('00000000-0000-4000-8000-000000000903') i), 'false');
SELECT pg_temp.rp_check('RP-39 an unknown or missing user is nobody',
  coalesce(public.request_identity('00000000-0000-4000-8000-000000000999')::text, '-') || coalesce(public.request_identity(NULL)::text, '-'), '--');
SELECT pg_temp.rp_check('RP-40 it puts the context back: nothing stays readable',
  coalesce(current_setting('app.auth_context', true), '') || coalesce(current_setting('app.actor_user_id', true), '')
    || pg_temp.rp_sees('tenant_memberships'), '-');
RESET ROLE;
UPDATE public.tenant_memberships SET status = 'SUSPENDED' WHERE id = '00000000-0000-4000-8000-000000000905';
SET ROLE :runtime_role;
SELECT pg_temp.rp_check('RP-41 a suspended membership is gone at the next request',
  public.request_identity('00000000-0000-4000-8000-000000000903')->>'memberships', '[]');
RESET ROLE;
UPDATE public.tenant_memberships SET status = 'ACTIVE' WHERE id = '00000000-0000-4000-8000-000000000905';
SELECT pg_temp.rp_check('RP-42 it runs with the caller''s rights',
  (SELECT prosecdef::text FROM pg_proc WHERE proname = 'request_identity'), 'false');
\set QUIET off
