-- Owner decision 2026-11-29: the platform adds its own SaaS plans from a form, each with its own code
-- (e.g. SCHOOL). The code stops being the fixed enum STARTER/PRO/ENTERPRISE/CUSTOM and becomes text checked by format.
-- No row changes: every existing code keeps its value, and subscriptions stay linked to their plan.
-- A plan that is not needed any more is disabled (is_active = false), never deleted.

ALTER TABLE "tenant_subscriptions" DROP CONSTRAINT "tenant_subscriptions_plan_code_fkey";
ALTER TABLE "tenant_subscriptions" ALTER COLUMN "plan_code" DROP DEFAULT;

ALTER TABLE "saas_plans" ALTER COLUMN "code" SET DATA TYPE TEXT USING "code"::text;
ALTER TABLE "tenant_subscriptions" ALTER COLUMN "plan_code" SET DATA TYPE TEXT USING "plan_code"::text;
ALTER TABLE "tenant_subscriptions" ALTER COLUMN "plan_code" SET DEFAULT 'STARTER';

ALTER TABLE "tenant_subscriptions"
  ADD CONSTRAINT "tenant_subscriptions_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "saas_plans"("code")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Upper-case letters, digits and underscores, starting with a letter (same rule as the API).
ALTER TABLE "saas_plans"
  ADD CONSTRAINT "saas_plans_code_format" CHECK ("code" ~ '^[A-Z][A-Z0-9_]{1,31}$');

-- The approval function declared its plan variable with the enum; same body with text.
CREATE OR REPLACE FUNCTION public.platform_approve_academy_application(
  p_application_id uuid,
  p_plan_code text DEFAULT NULL,
  p_review_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := public.current_app_user_id();
  v_app public.academy_applications%ROWTYPE;
  v_tenant uuid := gen_random_uuid();
  v_plan_code text;
  v_price double precision;
BEGIN
  IF NOT public.is_current_user_super_admin() THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_app FROM public.academy_applications WHERE id = p_application_id FOR UPDATE;
  IF v_app.id IS NULL THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_app.status = 'APPROVED' THEN
    RAISE EXCEPTION 'APPLICATION_ALREADY_APPROVED' USING ERRCODE = '22023';
  END IF;
  -- Owner decision B7 (2026-11-15): a REJECTED application can no longer be approved.
  IF v_app.status NOT IN ('PENDING_REVIEW', 'MORE_INFO_REQUESTED') THEN
    RAISE EXCEPTION 'APPLICATION_NOT_REVIEWABLE' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tenants (id, name, slug, status, currency, timezone, created_at, updated_at)
  VALUES (v_tenant, v_app.academy_name, v_app.academy_slug, 'ACTIVE', 'EGP', 'Africa/Cairo', now(), now());
  INSERT INTO public.branches (id, tenant_id, code, name, status, created_at, updated_at)
  VALUES (gen_random_uuid(), v_tenant, 'MAIN', 'الفرع الرئيسي', 'ACTIVE', now(), now());
  INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, created_at, updated_at)
  VALUES (gen_random_uuid(), v_tenant, v_app.applicant_user_id, 'OWNER', 'ACTIVE', now(), now());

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

  UPDATE public.academy_applications
  SET status = 'APPROVED',
      review_notes = nullif(trim(coalesce(p_review_notes, '')), ''),
      reviewed_by_user_id = v_actor,
      reviewed_at = now(),
      provisioned_tenant_id = v_tenant,
      updated_at = now()
  WHERE id = p_application_id;
  RETURN v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_approve_academy_application(uuid, text, text) FROM PUBLIC;

DROP TYPE "SaaSPlanCode";
