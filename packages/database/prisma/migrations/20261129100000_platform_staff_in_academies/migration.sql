-- Platform staff inside academies (owner decision 2026-11-28).
--
-- The platform owner and platform admins open any academy and manage its data (players, staff, branches, groups,
-- timetables, join requests) like an academy admin, but never take attendance. The API decides what they may do
-- (TenantGuard / PermissionsGuard: PLATFORM_STAFF_ACADEMY_PERMISSIONS). The two definer functions below checked an
-- academy membership of the actor; they now also accept an active (not suspended) platform owner or admin.
-- Additive: no table or data changes; the functions keep their signatures and grants.

CREATE OR REPLACE FUNCTION public.is_active_platform_staff(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_user AND NOT u.is_suspended AND (u.is_platform_super_admin OR u.is_platform_owner)
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_platform_staff(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.tenant_provision_account(
  p_email text,
  p_name text,
  p_phone text,
  p_password_hash text,
  p_role text,
  p_branch_id uuid,
  p_player_id uuid,
  p_guardian_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := public.current_app_user_id();
  v_tenant uuid := public.current_app_tenant_id();
  v_actor_role text;
  v_role text := nullif(upper(trim(coalesce(p_role, ''))), '');
  v_current uuid;
  v_found boolean;
  v_user uuid;
BEGIN
  IF v_actor IS NULL OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'PROVISION_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT m.role::text INTO v_actor_role
  FROM public.tenant_memberships m
  JOIN public.tenants t ON t.id = m.tenant_id
  JOIN public.users u ON u.id = m.user_id
  WHERE m.tenant_id = v_tenant AND m.user_id = v_actor AND m.status = 'ACTIVE' AND t.status = 'ACTIVE'
    AND NOT u.is_suspended AND m.role IN ('OWNER', 'MANAGER');
  -- Platform staff act inside any academy they open (owner decision 2026-11-28).
  IF v_actor_role IS NULL AND public.is_active_platform_staff(v_actor)
     AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = v_tenant) THEN
    v_actor_role := 'PLATFORM';
  END IF;
  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'PROVISION_NOT_PERMITTED' USING ERRCODE = '42501';
  END IF;

  IF v_role IS NULL AND p_player_id IS NULL AND p_guardian_id IS NULL THEN
    RAISE EXCEPTION 'NOTHING_TO_PROVISION' USING ERRCODE = '22023';
  END IF;
  IF v_role IS NOT NULL AND v_role NOT IN ('OWNER', 'MANAGER', 'COACH') THEN
    RAISE EXCEPTION 'ROLE_INVALID' USING ERRCODE = '22023';
  END IF;
  -- Whoever creates an account knows its first password, so only an owner may create another owner.
  IF v_role = 'OWNER' AND v_actor_role NOT IN ('OWNER', 'PLATFORM') THEN
    RAISE EXCEPTION 'PROVISION_NOT_PERMITTED' USING ERRCODE = '42501';
  END IF;
  IF p_branch_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = p_branch_id AND b.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'BRANCH_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF p_player_id IS NOT NULL THEN
    SELECT p.user_id, true INTO v_current, v_found
    FROM public.players p WHERE p.id = p_player_id AND p.tenant_id = v_tenant FOR UPDATE;
    IF NOT coalesce(v_found, false) THEN
      RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_current IS NOT NULL THEN
      RAISE EXCEPTION 'RECORD_ALREADY_LINKED' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF p_guardian_id IS NOT NULL THEN
    v_found := false;
    SELECT g.user_id, true INTO v_current, v_found
    FROM public.guardians g WHERE g.id = p_guardian_id AND g.tenant_id = v_tenant FOR UPDATE;
    IF NOT coalesce(v_found, false) THEN
      RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_current IS NOT NULL THEN
      RAISE EXCEPTION 'RECORD_ALREADY_LINKED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_user := public.insert_provisioned_user(p_email, p_name, p_phone, p_password_hash, false, false);

  IF v_role IS NOT NULL THEN
    INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, branch_id, created_at, updated_at)
    VALUES (gen_random_uuid(), v_tenant, v_user, v_role::public."TenantRole", 'ACTIVE', p_branch_id, now(), now());
  END IF;
  IF p_player_id IS NOT NULL THEN
    UPDATE public.players SET user_id = v_user, updated_at = now() WHERE id = p_player_id;
  END IF;
  IF p_guardian_id IS NOT NULL THEN
    UPDATE public.guardians SET user_id = v_user, updated_at = now() WHERE id = p_guardian_id;
  END IF;

  RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.link_join_request_account(p_request_id uuid, p_record_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := public.current_app_user_id();
  v_tenant uuid := public.current_app_tenant_id();
  v_applicant uuid;
  v_type public."JoinRequesterType";
  v_current uuid;
BEGIN
  IF v_actor IS NULL OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'LINK_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships m
    JOIN public.tenants t ON t.id = m.tenant_id
    JOIN public.users u ON u.id = m.user_id
    WHERE m.tenant_id = v_tenant AND m.user_id = v_actor AND m.status = 'ACTIVE' AND t.status = 'ACTIVE'
      AND NOT u.is_suspended
      AND (m.role IN ('OWNER', 'MANAGER', 'BRANCH_MANAGER', 'RECEPTIONIST')
           OR (m.role = 'COACH' AND m.can_review_applications))
  ) AND NOT (
    -- Platform staff review join requests inside any academy they open (owner decision 2026-11-28).
    public.is_active_platform_staff(v_actor) AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = v_tenant)
  ) THEN
    RAISE EXCEPTION 'LINK_NOT_PERMITTED' USING ERRCODE = '42501';
  END IF;

  SELECT r.applicant_user_id, r.requester_type INTO v_applicant, v_type
  FROM public.player_registration_requests r
  WHERE r.id = p_request_id AND r.tenant_id = v_tenant AND r.status = 'APPROVED';
  IF v_applicant IS NULL THEN
    RAISE EXCEPTION 'REQUEST_NOT_LINKABLE' USING ERRCODE = 'P0001';
  END IF;

  IF v_type = 'PLAYER' THEN
    SELECT p.user_id INTO v_current FROM public.players p WHERE p.id = p_record_id AND p.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_current = v_applicant THEN
      RETURN;
    END IF;
    IF v_current IS NOT NULL THEN
      RAISE EXCEPTION 'RECORD_ALREADY_LINKED' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.players p WHERE p.user_id = v_applicant) THEN
      RAISE EXCEPTION 'PLAYER_PROFILE_EXISTS' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.players SET user_id = v_applicant, updated_at = now() WHERE id = p_record_id;
  ELSE
    SELECT g.user_id INTO v_current FROM public.guardians g WHERE g.id = p_record_id AND g.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_current = v_applicant THEN
      RETURN;
    END IF;
    IF v_current IS NOT NULL THEN
      RAISE EXCEPTION 'RECORD_ALREADY_LINKED' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.guardians SET user_id = v_applicant, updated_at = now() WHERE id = p_record_id;
  END IF;
END;
$$;

-- The platform dashboard counts every academy's pending join requests: platform staff read join requests.
DROP POLICY IF EXISTS player_registration_requests_platform_super_admin ON public.player_registration_requests;
CREATE POLICY player_registration_requests_platform_super_admin ON public.player_registration_requests
  FOR SELECT TO PUBLIC
  USING (public.is_current_user_super_admin());
