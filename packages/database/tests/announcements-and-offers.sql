-- Announcements and offers (migration 20261231130000, owner decision 2026-12-31).
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.of_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.of_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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

SET client_min_messages = notice;
SET ROLE :runtime_role;
SELECT set_config('app.actor_user_id', :SUPER_ADMIN, false), set_config('app.tenant_id', '', false);

-- The offer: a month free, then 20% off for three months. A finished offer and one not started yet must not count.
INSERT INTO public.platform_announcements
  (id, title, message, starts_at, ends_at, offer_free_months, offer_discount_percent, offer_discount_months, updated_at)
VALUES
  (gen_random_uuid(), 'OF running', 'message', now() - interval '1 day', now() + interval '13 days', 1, 20, 3, now()),
  (gen_random_uuid(), 'OF finished', 'message', now() - interval '9 days', now() - interval '1 hour', 6, NULL, NULL, now()),
  (gen_random_uuid(), 'OF later', 'message', now() + interval '20 days', now() + interval '30 days', 6, NULL, NULL, now());

SELECT pg_temp.of_fail('OF-01 an offer always has an end',
  $$INSERT INTO public.platform_announcements (id, title, message, offer_free_months, updated_at)
    VALUES (gen_random_uuid(), 'X', 'x', 1, now())$$, 'platform_announcements_offer_ends');
SELECT pg_temp.of_fail('OF-02 a discount says for how long',
  $$INSERT INTO public.platform_announcements (id, title, message, ends_at, offer_discount_percent, updated_at)
    VALUES (gen_random_uuid(), 'X', 'x', now() + interval '1 day', 20, now())$$, 'platform_announcements_discount');
SELECT pg_temp.of_fail('OF-03 a button never runs a script',
  $$INSERT INTO public.platform_announcements (id, title, message, button_label, button_url, updated_at)
    VALUES (gen_random_uuid(), 'X', 'x', 'Go', 'javascript:alert(1)', now())$$, 'platform_announcements_button');
SELECT pg_temp.of_fail('OF-04 nor leaves the site unseen',
  $$INSERT INTO public.platform_announcements (id, title, message, button_label, button_url, updated_at)
    VALUES (gen_random_uuid(), 'X', 'x', 'Go', '//other.test', now())$$, 'platform_announcements_button');

-- An applicant registers: the database writes the offer.
SELECT set_config('app.actor_user_id', :PLAIN, false);
SELECT pg_temp.of_fail('OF-05 a plain user writes no announcement',
  $$INSERT INTO public.platform_announcements (id, title, message, updated_at)
    VALUES (gen_random_uuid(), 'X', 'x', now())$$, 'row-level security');
SELECT pg_temp.of_fail('OF-06 an applicant cannot claim an offer',
  $$INSERT INTO public.academy_applications (id, applicant_user_id, academy_name, academy_slug, contact_email,
      offer_free_months, created_at, updated_at)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000060', 'OF', 'of-claim', 'of@example.test', 12, now(), now())$$,
  'permission denied');
INSERT INTO public.academy_applications
  (id, applicant_user_id, academy_name, academy_slug, contact_email, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-0000000f0001', :PLAIN, 'OF Academy', 'of-academy', 'of@example.test', now(), now());
SELECT pg_temp.of_check('OF-07 the application keeps the running offer',
  (SELECT offer_title = 'OF running' AND offer_free_months = 1 AND offer_discount_percent = 20
     AND offer_discount_months = 3
   FROM public.academy_applications WHERE id = '00000000-0000-4000-8000-0000000f0001'));

-- The plan chosen at registration (migration 20261231140000): the applicant writes it once and cannot change it later.
INSERT INTO public.academy_applications
  (id, applicant_user_id, academy_name, academy_slug, contact_email, requested_plan_code, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-0000000f0003', :PLAIN, 'OF Plan', 'of-plan', 'of@example.test', 'PRO', now(), now());
SELECT pg_temp.of_check('OF-11 the application keeps the plan it asked for',
  (SELECT requested_plan_code = 'PRO' FROM public.academy_applications
   WHERE id = '00000000-0000-4000-8000-0000000f0003'));
SELECT pg_temp.of_fail('OF-12 the plan asked for is not rewritten',
  $$UPDATE public.academy_applications SET requested_plan_code = 'ENTERPRISE'
    WHERE id = '00000000-0000-4000-8000-0000000f0003'$$, 'permission denied');

-- The offer is stopped; the promise stays.
SELECT set_config('app.actor_user_id', :SUPER_ADMIN, false);
UPDATE public.platform_announcements SET is_active = false WHERE title = 'OF running';
SELECT public.platform_approve_academy_application('00000000-0000-4000-8000-0000000f0001'::uuid, 'PRO')::text
  AS of_tenant \gset
SELECT pg_temp.of_check('OF-08 approval gives the free month as a trial, then the discount',
  (SELECT status = 'TRIAL' AND trial_ends_at = renewal_date
     AND renewal_date::date = (now() + interval '1 month')::date
     AND discount_percent = 20 AND discount_ends_at::date = (now() + interval '1 month' + interval '3 months')::date
   FROM public.tenant_subscriptions WHERE tenant_id = :'of_tenant'::uuid));

SELECT set_config('app.actor_user_id', :PLAIN, false);
INSERT INTO public.academy_applications
  (id, applicant_user_id, academy_name, academy_slug, contact_email, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-0000000f0002', :PLAIN, 'OF Second', 'of-second', 'of@example.test', now(), now());
SELECT pg_temp.of_check('OF-09 without a running offer nothing is promised',
  (SELECT offer_title IS NULL AND offer_free_months IS NULL AND offer_discount_percent IS NULL
   FROM public.academy_applications WHERE id = '00000000-0000-4000-8000-0000000f0002'));
SELECT set_config('app.actor_user_id', :SUPER_ADMIN, false);
SELECT public.platform_approve_academy_application('00000000-0000-4000-8000-0000000f0002'::uuid, 'PRO')::text
  AS of_plain \gset
SELECT pg_temp.of_check('OF-10 and approval works as before',
  (SELECT status = 'ACTIVE' AND trial_ends_at IS NULL AND discount_percent IS NULL
     AND renewal_date::date = (now() + interval '1 month')::date
   FROM public.tenant_subscriptions WHERE tenant_id = :'of_plain'::uuid));

RESET ROLE;
SELECT set_config('app.actor_user_id', '', false);
