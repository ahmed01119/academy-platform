-- Weekly academy report by e-mail (owner decision 2026-11-28): every Friday at 22:00 academy time the API e-mails the
-- week's report to the owners of each active academy. The job runs without a signed-in user, so two definer
-- functions give it exactly what it needs: the recipients, and a once-per-week claim (so restarts or several API
-- instances never send it twice). Additive: one new table, two functions.

CREATE TABLE public.academy_report_deliveries (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  period_end date NOT NULL,
  sent_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX academy_report_deliveries_tenant_id_period_end_key
  ON public.academy_report_deliveries (tenant_id, period_end);

-- Only the definer functions below touch the table (no policies, no grants to the runtime roles).
ALTER TABLE public.academy_report_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_report_deliveries FORCE ROW LEVEL SECURITY;

-- Owners of every active academy, with the academy's time zone.
CREATE OR REPLACE FUNCTION public.weekly_report_recipients()
RETURNS TABLE (tenant_id uuid, tenant_name text, timezone text, user_id uuid, email text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.id, t.name, t.timezone, u.id, u.email, u.name
  FROM public.tenants t
  JOIN public.tenant_memberships m ON m.tenant_id = t.id AND m.role = 'OWNER' AND m.status = 'ACTIVE'
  JOIN public.users u ON u.id = m.user_id AND NOT u.is_suspended
  WHERE t.status = 'ACTIVE'
  ORDER BY t.id;
$$;

-- True the first time a week's report of an academy is claimed, false afterwards.
CREATE OR REPLACE FUNCTION public.claim_weekly_report(p_tenant_id uuid, p_period_end date)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.academy_report_deliveries (id, tenant_id, period_end)
  VALUES (gen_random_uuid(), p_tenant_id, p_period_end)
  ON CONFLICT (tenant_id, period_end) DO NOTHING;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.weekly_report_recipients() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_weekly_report(uuid, date) FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.weekly_report_recipients() TO %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.claim_weekly_report(uuid, date) TO %I', r);
  END LOOP;
END $$;

-- Rollback (forward migration): DROP FUNCTION public.claim_weekly_report(uuid, date),
-- public.weekly_report_recipients(); DROP TABLE public.academy_report_deliveries;
