-- Owner decision 2026-11-29: platform staff create an academy directly (no application), together with its owner's
-- account, which is made first in the same transaction by platform_provision_account and e-mailed like any account
-- created with a first password. Additive: one new definer function, no row or table changes.

-- Creates the academy (ACTIVE), its main branch, the OWNER membership of p_owner_user_id and the subscription
-- (p_plan_code when it is an active plan, otherwise STARTER) — the same rows an approved application gets.
CREATE OR REPLACE FUNCTION public.platform_create_academy(
  p_owner_user_id uuid,
  p_name text,
  p_slug text,
  p_phone text,
  p_email text,
  p_address text,
  p_plan_code text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_plan_code text;
  v_price double precision;
BEGIN
  IF NOT public.is_current_user_super_admin() THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF length(v_name) < 2 OR v_slug !~ '^[a-z0-9-]{2,50}$' THEN
    RAISE EXCEPTION 'ACADEMY_DATA_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_owner_user_id) THEN
    RAISE EXCEPTION 'OWNER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  -- The link is taken by an academy, or reserved by an application still under review.
  IF EXISTS (SELECT 1 FROM public.tenants WHERE slug = v_slug)
     OR EXISTS (SELECT 1 FROM public.academy_applications
                WHERE academy_slug = v_slug AND status IN ('PENDING_REVIEW', 'MORE_INFO_REQUESTED')) THEN
    RAISE EXCEPTION 'ACADEMY_SLUG_TAKEN' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.tenants (id, name, slug, status, currency, timezone, phone, email, address, created_at, updated_at)
  VALUES (v_tenant, v_name, v_slug, 'ACTIVE', 'EGP', 'Africa/Cairo',
          nullif(trim(coalesce(p_phone, '')), ''), nullif(lower(trim(coalesce(p_email, ''))), ''),
          nullif(trim(coalesce(p_address, '')), ''), now(), now());
  INSERT INTO public.branches (id, tenant_id, code, name, status, created_at, updated_at)
  VALUES (gen_random_uuid(), v_tenant, 'MAIN', 'الفرع الرئيسي', 'ACTIVE', now(), now());
  INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, created_at, updated_at)
  VALUES (gen_random_uuid(), v_tenant, p_owner_user_id, 'OWNER', 'ACTIVE', now(), now());

  SELECT p.code, p.price_monthly INTO v_plan_code, v_price
  FROM public.saas_plans p
  WHERE p.code = p_plan_code AND p.is_active;
  INSERT INTO public.tenant_subscriptions (
    id, tenant_id, plan_code, status, billing_cycle, negotiated_price, currency, renewal_date, auto_renew,
    created_at, updated_at
  )
  VALUES (
    gen_random_uuid(), v_tenant, coalesce(v_plan_code, 'STARTER'), 'ACTIVE', 'MONTHLY', v_price, 'EGP',
    now() + interval '1 month', true, now(), now()
  );
  RETURN v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_create_academy(uuid, text, text, text, text, text, text) FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION public.platform_create_academy(uuid, text, text, text, text, text, text) TO %I', r
    );
  END LOOP;
END $$;

-- Rollback (forward migration): DROP FUNCTION public.platform_create_academy(uuid, text, text, text, text, text, text);
