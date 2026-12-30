-- Owner request 2026-12-30: an academy uploads its logo (when it registers, or later in the settings).
--
-- The image lives in its own table so reading an academy or an application never loads it. A logo belongs to exactly one
-- owner: the application it came with, then, once approved, the academy. tenants.logo_url keeps the address it is served
-- at (/v1/academy-logos/<id>); a new image gets a new id, so browsers may keep it forever.
--
-- Additive: one table and one function. No existing row changes.

CREATE TABLE "academy_logos" (
  "id" UUID NOT NULL,
  "tenant_id" UUID,
  "application_id" UUID,
  "content_type" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "academy_logos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academy_logos_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "academy_logos_application_id_fkey" FOREIGN KEY ("application_id")
    REFERENCES "academy_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "academy_logos_one_owner" CHECK (num_nonnulls("tenant_id", "application_id") = 1),
  -- Raster images only: an SVG can carry scripts.
  CONSTRAINT "academy_logos_content_type" CHECK ("content_type" IN ('image/png', 'image/jpeg', 'image/webp')),
  CONSTRAINT "academy_logos_size" CHECK (octet_length("data") BETWEEN 1 AND 307200)
);
CREATE UNIQUE INDEX "academy_logos_tenant_id_key" ON "academy_logos"("tenant_id");
CREATE UNIQUE INDEX "academy_logos_application_id_key" ON "academy_logos"("application_id");

ALTER TABLE "academy_logos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "academy_logos" FORCE ROW LEVEL SECURITY;

CREATE POLICY academy_logos_tenant ON public.academy_logos
  FOR ALL TO PUBLIC
  USING (tenant_id = public.current_app_tenant_id())
  WITH CHECK (tenant_id = public.current_app_tenant_id());

-- Reviewing applications, and handing the logo to the academy on approval.
CREATE POLICY academy_logos_platform_admin ON public.academy_logos
  FOR ALL TO PUBLIC
  USING (public.is_current_user_super_admin())
  WITH CHECK (public.is_current_user_super_admin());

-- The applicant adds a logo to their own application while it waits for review.
CREATE POLICY academy_logos_applicant_insert ON public.academy_logos
  FOR INSERT TO PUBLIC
  WITH CHECK (
    tenant_id IS NULL
    AND EXISTS (
      SELECT 1 FROM public.academy_applications a
      WHERE a.id = application_id
        AND a.applicant_user_id = public.current_app_user_id()
        AND a.status = 'PENDING_REVIEW'
    )
  );

-- An <img> request has no academy context: one image by its random id, nothing else (no listing, no owner).
CREATE OR REPLACE FUNCTION public.academy_logo_content(p_id uuid)
RETURNS TABLE (content_type text, data bytea)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.content_type, l.data FROM public.academy_logos l WHERE l.id = p_id;
$$;
REVOKE ALL ON FUNCTION public.academy_logo_content(uuid) FROM PUBLIC;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.academy_logos TO %I', r);
    EXECUTE format('REVOKE TRUNCATE ON TABLE public.academy_logos FROM %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.academy_logo_content(uuid) TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration): DROP FUNCTION public.academy_logo_content(uuid); DROP TABLE public.academy_logos;
--   UPDATE public.tenants SET logo_url = NULL WHERE logo_url LIKE '/v1/academy-logos/%';
