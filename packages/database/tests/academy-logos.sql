-- Academy logos and colours (migrations 20261230110000 and 20261230120000, owner request 2026-12-30): who may add, change and read one.
-- Run after phase3a2-fixtures.sql on an isolated database, by the admin role. Every check runs AS the runtime role.
\set QUIET on
SET client_min_messages = notice;

CREATE OR REPLACE FUNCTION pg_temp.lg_check(p_label text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %', p_label;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
CREATE OR REPLACE FUNCTION pg_temp.lg_fail(p_label text, p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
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

-- An applicant (user 31) with one application waiting for review; user 60 is somebody else.
INSERT INTO public.academy_applications (id, applicant_user_id, academy_name, academy_slug, contact_email, updated_at)
VALUES ('00000000-0000-4000-8000-00000000ab01', '00000000-0000-4000-8000-000000000031', 'Logo Academy', 'logo-academy',
        'applicant-b@example.test', now());

SET ROLE :runtime_role;
SELECT set_config('app.tenant_id', '', false);

SELECT set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000060', false);
SELECT pg_temp.lg_fail('LG-01 nobody adds a logo to another person''s application',
  $$INSERT INTO public.academy_logos (id, application_id, content_type, data)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-00000000ab01', 'image/png', '\x01')$$, 'row-level security');

SELECT set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000031', false);
INSERT INTO public.academy_logos (id, application_id, content_type, data)
VALUES ('00000000-0000-4000-8000-00000000ac01', '00000000-0000-4000-8000-00000000ab01', 'image/png', '\x01');
SELECT pg_temp.lg_check('LG-02 the applicant adds a logo but cannot list the table',
  NOT EXISTS (SELECT 1 FROM public.academy_logos));
SELECT pg_temp.lg_fail('LG-03 an applicant cannot give a logo to an academy',
  $$INSERT INTO public.academy_logos (id, tenant_id, content_type, data)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'image/png', '\x01')$$, 'row-level security');

-- Academy A saves its own logo; academy B neither sees nor removes it.
SELECT set_config('app.tenant_id', '00000000-0000-4000-8000-0000000000a1', false),
       set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000010', false);
INSERT INTO public.academy_logos (id, tenant_id, content_type, data)
VALUES ('00000000-0000-4000-8000-00000000ac02', '00000000-0000-4000-8000-0000000000a1', 'image/webp', '\x02');
SELECT pg_temp.lg_check('LG-04 an academy sees only its own logo', (SELECT count(*) = 1 FROM public.academy_logos));
SELECT pg_temp.lg_fail('LG-05 images only',
  $$UPDATE public.academy_logos SET content_type = 'image/svg+xml'$$, 'academy_logos_content_type');

SELECT set_config('app.tenant_id', '00000000-0000-4000-8000-0000000000b1', false),
       set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000020', false);
DELETE FROM public.academy_logos;
SELECT pg_temp.lg_fail('LG-06 no academy saves a logo for another',
  $$INSERT INTO public.academy_logos (id, tenant_id, content_type, data)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-0000000000e1', 'image/png', '\x01')$$, 'row-level security');

-- Without any context (an <img> request): one image by its id, never the table.
SELECT set_config('app.tenant_id', '', false), set_config('app.actor_user_id', '', false);
SELECT pg_temp.lg_check('LG-07 a logo is readable by its id only, and survived academy B',
  NOT EXISTS (SELECT 1 FROM public.academy_logos)
  AND (SELECT data = '\x02'::bytea AND content_type = 'image/webp'
       FROM public.academy_logo_content('00000000-0000-4000-8000-00000000ac02')));

-- Approval: a platform admin hands the logo to the academy.
SELECT set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000002', false);
UPDATE public.academy_logos SET tenant_id = '00000000-0000-4000-8000-0000000000b1', application_id = NULL
WHERE id = '00000000-0000-4000-8000-00000000ac01';
SELECT pg_temp.lg_check('LG-08 a platform admin moves an application logo to its academy',
  (SELECT count(*) = 1 FROM public.academy_logos WHERE tenant_id = '00000000-0000-4000-8000-0000000000b1'));
SELECT pg_temp.lg_fail('LG-09 a logo always has an owner',
  $$UPDATE public.academy_logos SET tenant_id = NULL$$, 'academy_logos_one_owner');

-- The academy's colour (migration 20261230120000): #rrggbb only, chosen by the applicant, then kept by the academy.
SELECT set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000031', false);
INSERT INTO public.academy_applications (id, applicant_user_id, academy_name, academy_slug, contact_email, brand_color,
                                         created_at, updated_at)
VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000031', 'Colour Academy', 'colour-academy',
        'applicant-b@example.test', '#c8102e', now(), now());
SELECT pg_temp.lg_fail('LG-10 a colour is #rrggbb, never other text',
  $$INSERT INTO public.academy_applications (id, applicant_user_id, academy_name, academy_slug, contact_email, brand_color,
                                             created_at, updated_at)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000031', 'Bad', 'bad-colour', 'applicant-b@example.test',
            'red;background:url(x)', now(), now())$$, 'brand_color_hex');

SELECT set_config('app.tenant_id', '00000000-0000-4000-8000-0000000000a1', false),
       set_config('app.actor_user_id', '00000000-0000-4000-8000-000000000010', false);
UPDATE public.tenants SET brand_color = '#1b5e20' WHERE id = '00000000-0000-4000-8000-0000000000a1';
UPDATE public.tenants SET brand_color = '#000000' WHERE id = '00000000-0000-4000-8000-0000000000b1';

SELECT set_config('app.tenant_id', '', false), set_config('app.actor_user_id', '', false);
SELECT pg_temp.lg_check('LG-11 an academy changes only its own colour, readable for its e-mails by its id',
  NOT EXISTS (SELECT 1 FROM public.tenants)
  AND (SELECT brand_color = '#1b5e20' FROM public.academy_brand('00000000-0000-4000-8000-0000000000a1'))
  AND (SELECT brand_color IS NULL FROM public.academy_brand('00000000-0000-4000-8000-0000000000b1')));

RESET ROLE;
SELECT set_config('app.actor_user_id', '', false);
