-- Owner request 2026-12-30: the academy's own colour across the app, the player and guardian portals and its e-mails.
--
-- Additive: one nullable column on tenants and on academy_applications (NULL = the platform's colours) and one read
-- function. No existing row changes, and the previous API version keeps working on this schema.

ALTER TABLE "tenants" ADD COLUMN "brand_color" TEXT;
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_brand_color_hex"
  CHECK ("brand_color" ~ '^#[0-9a-f]{6}$');

ALTER TABLE "academy_applications" ADD COLUMN "brand_color" TEXT;
ALTER TABLE "academy_applications" ADD CONSTRAINT "academy_applications_brand_color_hex"
  CHECK ("brand_color" ~ '^#[0-9a-f]{6}$');

-- E-mails sent without an academy context (a join request just received, a guardian link request) still carry the
-- academy's logo and colour. Both are public already: they are on every page and e-mail of the academy.
CREATE OR REPLACE FUNCTION public.academy_brand(p_tenant_id uuid)
RETURNS TABLE (logo_url text, brand_color text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.logo_url, t.brand_color FROM public.tenants t WHERE t.id = p_tenant_id AND t.status = 'ACTIVE';
$$;
REVOKE ALL ON FUNCTION public.academy_brand(uuid) FROM PUBLIC;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    -- The runtime role may insert only named columns of an application (20261117090000).
    EXECUTE format('GRANT INSERT (brand_color) ON TABLE public.academy_applications TO %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.academy_brand(uuid) TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration): DROP FUNCTION public.academy_brand(uuid);
--   ALTER TABLE public.tenants DROP COLUMN brand_color; ALTER TABLE public.academy_applications DROP COLUMN brand_color;
