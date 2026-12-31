-- Owner request 2026-12-31: an academy chooses its plan while registering; the platform admin sees it and decides.
--
-- Additive: one nullable column (NULL = no plan chosen). No existing row changes, and the previous API version keeps
-- working on this schema. No foreign key: the code records what was asked for, whatever happens to the plan later.

ALTER TABLE public.academy_applications ADD COLUMN requested_plan_code text;
ALTER TABLE public.academy_applications ADD CONSTRAINT academy_applications_requested_plan_code
  CHECK (length(requested_plan_code) BETWEEN 1 AND 64);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    -- The runtime role may insert only named columns of an application (20261117090000), and never change them after.
    EXECUTE format('GRANT INSERT (requested_plan_code) ON TABLE public.academy_applications TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration): ALTER TABLE public.academy_applications DROP COLUMN requested_plan_code;
