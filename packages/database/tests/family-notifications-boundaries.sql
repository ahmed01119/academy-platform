-- News to guardians and their phones (migration 20261231090000, owner decision 2026-12-31).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.fn_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.fn_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE OR REPLACE FUNCTION pg_temp.fn_ctx(p_actor text, p_tenant text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.actor_user_id', p_actor, false), set_config('app.tenant_id', p_tenant, false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.fn_item(p_player text, p_key text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_build_object('player_id', p_player, 'type', 'SYSTEM', 'title', 'T', 'body', 'B', 'key', p_key));
$$;

-- Child 811 of academy A has two guardian accounts, 801 (twice in the list) and 802 (suspended); child 812 has a guardian
-- without an account; child 813 of academy B belongs to 801.
INSERT INTO public.users (id, email, password_hash, name, is_suspended, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000801', 'fn-801@example.test', '$argon2id$v=19$synthetic', 'FN 801', false, now()),
  ('00000000-0000-4000-8000-000000000802', 'fn-802@example.test', '$argon2id$v=19$synthetic', 'FN 802', true, now()),
  ('00000000-0000-4000-8000-000000000803', 'fn-803@example.test', '$argon2id$v=19$synthetic', 'FN 803', false, now());
INSERT INTO public.players (id, tenant_id, first_name, last_name, date_of_birth, emergency_contact_name, emergency_contact_phone, updated_at)
SELECT ('00000000-0000-4000-8000-000000000' || v.n)::uuid, ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, 'FN', v.n::text, '2012-01-01', 'Contact', '000', now()
FROM (VALUES (811, 'a1'), (812, 'a1'), (813, 'b1')) v(n, t);
INSERT INTO public.guardians (id, tenant_id, player_id, first_name, last_name, phone, user_id, updated_at)
SELECT gen_random_uuid(), ('00000000-0000-4000-8000-0000000000' || v.t)::uuid, ('00000000-0000-4000-8000-000000000' || v.p)::uuid,
       'FN', 'Guardian', '000', ('00000000-0000-4000-8000-000000000' || v.u)::uuid, now()
FROM (VALUES ('a1', 811, '801'), ('a1', 811, '801'), ('a1', 811, '802'), ('a1', 812, NULL), ('b1', 813, '801')) v(t, p, u);

SET client_min_messages = notice;
SET ROLE :runtime_role;

-- Devices.
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000801');
SELECT public.save_push_subscription('https://push.example/one', 'k1', 'a1', 'en');
SELECT public.save_push_subscription('https://push.example/two', 'k2', 'a2', 'fr');
SELECT pg_temp.fn_check('FN-01 a user sees his own devices, an unknown language becomes Arabic',
  (SELECT string_agg(locale, ',' ORDER BY endpoint) FROM public.push_subscriptions) = 'en,ar');
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000803');
SELECT pg_temp.fn_check('FN-02 and nobody else''s', NOT EXISTS (SELECT 1 FROM public.push_subscriptions));
DELETE FROM public.push_subscriptions;
SELECT public.save_push_subscription('https://push.example/two', 'k3', 'a3', 'ar');
SELECT pg_temp.fn_check('FN-03 a shared phone moves to the account that allowed last',
  (SELECT string_agg(p256dh, ',') FROM public.push_subscriptions) = 'k3');
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000801');
SELECT pg_temp.fn_check('FN-04 and leaves the first account, whose other device nobody could remove',
  (SELECT string_agg(endpoint, ',') FROM public.push_subscriptions) = 'https://push.example/one');
SELECT pg_temp.fn_fail('FN-05 devices are not written directly',
  $$INSERT INTO public.push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000801', 'https://x', 'k', 'a')$$,
  'permission denied');
SELECT pg_temp.fn_fail('FN-06 nor moved to another account',
  $$UPDATE public.push_subscriptions SET user_id = '00000000-0000-4000-8000-000000000803'$$, 'permission denied');
SELECT pg_temp.fn_fail('FN-07 a device address must be https',
  $$SELECT public.save_push_subscription('http://push.example/x', 'k', 'a', 'ar')$$, 'PUSH_SUBSCRIPTION_INVALID');
SELECT pg_temp.fn_ctx('');
SELECT pg_temp.fn_fail('FN-08 and needs a signed-in user',
  $$SELECT public.save_push_subscription('https://push.example/x', 'k', 'a', 'ar')$$, 'PUSH_USER_REQUIRED');

-- News, sent by the coach of academy A.
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.fn_check('FN-09 each guardian account hears once, a suspended one never, with his device',
  (SELECT string_agg(right(user_id::text, 3) || ' ' || href || ' ' || endpoint, ',')
   FROM public.notify_player_guardians('00000000-0000-4000-8000-0000000000a1', pg_temp.fn_item('00000000-0000-4000-8000-000000000811', 'k1')))
  = '801 /guardian https://push.example/one');
SELECT pg_temp.fn_check('FN-10 the same news is not sent again',
  NOT EXISTS (SELECT 1 FROM public.notify_player_guardians('00000000-0000-4000-8000-0000000000a1', pg_temp.fn_item('00000000-0000-4000-8000-000000000811', 'k1'))));
SELECT pg_temp.fn_check('FN-11 a guardian without an account gets nothing',
  NOT EXISTS (SELECT 1 FROM public.notify_player_guardians('00000000-0000-4000-8000-0000000000a1', pg_temp.fn_item('00000000-0000-4000-8000-000000000812', 'k1'))));
SELECT pg_temp.fn_check('FN-12 nor does a player of another academy',
  NOT EXISTS (SELECT 1 FROM public.notify_player_guardians('00000000-0000-4000-8000-0000000000a1', pg_temp.fn_item('00000000-0000-4000-8000-000000000813', 'k2'))));
SELECT pg_temp.fn_fail('FN-13 only for the academy the sender works in',
  $$SELECT * FROM public.notify_player_guardians('00000000-0000-4000-8000-0000000000b1', '[]')$$, 'NOTIFICATION_NOT_PERMITTED');
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000803', '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.fn_fail('FN-14 and only by its staff',
  $$SELECT * FROM public.notify_player_guardians('00000000-0000-4000-8000-0000000000a1', '[]')$$, 'NOTIFICATION_NOT_PERMITTED');
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000801');
SELECT pg_temp.fn_check('FN-15 the guardian finds one notification under his bell',
  (SELECT count(*) FROM public.app_notifications WHERE title = 'T' AND dedupe_key = 'k1') = 1);


-- Everybody's own notifications reach his phone (migration 20261231150000).
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000803');
SELECT public.create_app_notification('00000000-0000-4000-8000-000000000803', NULL, 'SYSTEM', 'Mine', 'Body', '/player')::text AS fn_id \gset
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.fn_check('FN-17 a new notification is sent to the devices of the person it is for, and only his',
  (SELECT string_agg(right(user_id::text, 3) || ' ' || title || ' ' || href || ' ' || endpoint, ',')
   FROM public.notification_devices(ARRAY[:'fn_id']::uuid[])) = '803 Mine /player https://push.example/two');
SELECT pg_temp.fn_check('FN-18 an unknown notification reveals no device',
  NOT EXISTS (SELECT 1 FROM public.notification_devices(ARRAY[gen_random_uuid()])));
SELECT pg_temp.fn_ctx('');
SELECT pg_temp.fn_check('FN-19 nor does anything without a signed-in user',
  NOT EXISTS (SELECT 1 FROM public.notification_devices(ARRAY[:'fn_id']::uuid[])));
RESET ROLE;
UPDATE public.app_notifications SET created_at = now() - interval '11 minutes' WHERE id = :'fn_id'::uuid;
SET ROLE :runtime_role;
SELECT pg_temp.fn_ctx('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.fn_check('FN-20 nor an old notification',
  NOT EXISTS (SELECT 1 FROM public.notification_devices(ARRAY[:'fn_id']::uuid[])));

-- CI runs the next suites in this session: leave no context behind.
SELECT pg_temp.fn_ctx('');
RESET ROLE;
UPDATE public.users SET is_suspended = true WHERE id = '00000000-0000-4000-8000-000000000801';
SELECT pg_temp.fn_check('FN-16 a suspended account keeps no device',
  NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = '00000000-0000-4000-8000-000000000801'));
\set QUIET off
