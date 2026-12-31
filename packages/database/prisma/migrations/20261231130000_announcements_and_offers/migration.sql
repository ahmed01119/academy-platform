-- Announcements and offers (owner decision 2026-12-31): the platform writes an announcement, chooses where it shows
-- (landing page, inside the app) and from when to when. It can carry an offer for academies that register in that
-- period: free months, or a percentage off for a number of months. Additive only.

ALTER TABLE public.platform_announcements
  ADD COLUMN show_on_landing boolean NOT NULL DEFAULT false,
  ADD COLUMN show_in_app boolean NOT NULL DEFAULT true,
  ADD COLUMN button_label text,
  ADD COLUMN button_url text,
  ADD COLUMN offer_free_months smallint,
  ADD COLUMN offer_discount_percent smallint,
  ADD COLUMN offer_discount_months smallint,
  ADD CONSTRAINT platform_announcements_period CHECK (ends_at IS NULL OR ends_at > starts_at),
  ADD CONSTRAINT platform_announcements_button CHECK (
    (button_label IS NULL) = (button_url IS NULL)
    -- A page of this site or a secure address: never javascript: or //other-site.
    AND (button_url IS NULL OR button_url ~ '^(/([^/\\]|$)|https://)')
  ),
  ADD CONSTRAINT platform_announcements_free_months CHECK (offer_free_months BETWEEN 1 AND 12),
  ADD CONSTRAINT platform_announcements_discount CHECK (
    (offer_discount_percent IS NULL) = (offer_discount_months IS NULL)
    AND (offer_discount_percent IS NULL OR offer_discount_percent BETWEEN 1 AND 100)
    AND (offer_discount_months IS NULL OR offer_discount_months BETWEEN 1 AND 24)
  ),
  -- An offer always ends: a forgotten one would go on for ever.
  ADD CONSTRAINT platform_announcements_offer_ends CHECK (
    (offer_free_months IS NULL AND offer_discount_percent IS NULL) OR ends_at IS NOT NULL
  );

-- What the academy was promised on the day it registered; a later change of the offer does not touch it.
ALTER TABLE public.academy_applications
  ADD COLUMN offer_title text,
  ADD COLUMN offer_free_months smallint,
  ADD COLUMN offer_discount_percent smallint,
  ADD COLUMN offer_discount_months smallint;

ALTER TABLE public.tenant_subscriptions
  ADD COLUMN discount_percent smallint,
  ADD COLUMN discount_ends_at timestamptz(3),
  ADD CONSTRAINT tenant_subscriptions_discount CHECK (
    (discount_percent IS NULL) = (discount_ends_at IS NULL)
    AND (discount_percent IS NULL OR discount_percent BETWEEN 1 AND 100)
  );

-- The database records the running offer on every new application: the applicant cannot choose or invent one.
CREATE FUNCTION public.academy_application_offer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offer public.platform_announcements%ROWTYPE;
BEGIN
  SELECT * INTO v_offer
  FROM public.platform_announcements a
  WHERE a.is_active
    AND a.starts_at <= now()
    AND a.ends_at > now()
    AND (a.offer_free_months IS NOT NULL OR a.offer_discount_percent IS NOT NULL)
  ORDER BY a.starts_at DESC, a.id
  LIMIT 1;
  NEW.offer_title := v_offer.title;
  NEW.offer_free_months := v_offer.offer_free_months;
  NEW.offer_discount_percent := v_offer.offer_discount_percent;
  NEW.offer_discount_months := v_offer.offer_discount_months;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.academy_application_offer() FROM PUBLIC;

CREATE TRIGGER academy_applications_offer
  BEFORE INSERT ON public.academy_applications
  FOR EACH ROW EXECUTE FUNCTION public.academy_application_offer();

-- Approval gives the promised offer. Free months are a trial that ends on the first renewal date; the discount counts
-- from there. Without an offer nothing changes (same body as 20261129130000).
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
  v_price numeric(12, 2);
  v_free_until timestamptz;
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
  v_free_until := now() + make_interval(months => v_app.offer_free_months);
  INSERT INTO public.tenant_subscriptions (
    id, tenant_id, plan_code, status, billing_cycle, negotiated_price, currency, renewal_date, trial_ends_at,
    discount_percent, discount_ends_at, auto_renew, created_at, updated_at
  )
  VALUES (
    gen_random_uuid(), v_tenant, coalesce(v_plan_code, 'STARTER'),
    (CASE WHEN v_free_until IS NULL THEN 'ACTIVE' ELSE 'TRIAL' END)::public."SaaSSubscriptionStatus",
    'MONTHLY', v_price, 'EGP', coalesce(v_free_until, now() + interval '1 month'), v_free_until,
    v_app.offer_discount_percent,
    coalesce(v_free_until, now()) + make_interval(months => v_app.offer_discount_months),
    true, now(), now()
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
