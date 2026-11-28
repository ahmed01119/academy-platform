-- =====================================================================================================================
-- Accounts created with a password chosen by their creator (owner decision 2026-11-28)
-- =====================================================================================================================
-- Whoever creates an account (a platform administrator adding a super admin or an academy member; an academy owner or
-- manager adding a staff member, a player or a guardian) types its first password. The API e-mails it to the person;
-- the e-mail button opens the sign-in page with the address and password filled in. The account is created with
-- must_reset_password = true, so the API refuses everything except the account page, the password change and sign-out
-- until the person picks their own password (the existing trigger clears the flag when password_hash changes).
--
-- An address that already has an account is refused (EMAIL_TAKEN): nobody can replace another person's password.
--
-- The runtime role cannot write must_reset_password, the platform flags, memberships for other users' accounts it
-- creates, or players.user_id / guardians.user_id, so everything runs in definer functions that check who is asking:
--   * platform_provision_account(...)  - a platform super admin; platform roles need the platform owner;
--   * tenant_provision_account(...)    - an ACTIVE OWNER or MANAGER of the current, ACTIVE academy. It creates the
--                                        account and, in the same statement, the staff membership and/or the link to
--                                        the academy's player or guardian record. Only an OWNER may create an OWNER.
-- Password hashes are computed by the API (argon2id); the functions accept only argon2 hashes.
--
-- Errors (SQLSTATE P0001 unless noted): PROVISION_CONTEXT_REQUIRED (42501), PROVISION_NOT_PERMITTED (42501),
-- PLATFORM_ADMIN_REQUIRED (42501), PLATFORM_OWNER_REQUIRED (42501), EMAIL_INVALID (22023), NAME_INVALID (22023),
-- PASSWORD_HASH_INVALID (22023), ROLE_INVALID (22023), NOTHING_TO_PROVISION (22023), EMAIL_TAKEN, BRANCH_NOT_FOUND,
-- RECORD_NOT_FOUND, RECORD_ALREADY_LINKED.
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- insert_provisioned_user (internal: never granted to the runtime roles; called only by the two functions below)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.insert_provisioned_user(
  p_email text,
  p_name text,
  p_phone text,
  p_password_hash text,
  p_is_platform_super_admin boolean,
  p_is_platform_owner boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := trim(coalesce(p_name, ''));
BEGIN
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'EMAIL_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_name = '' OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'NAME_INVALID' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_password_hash, '') !~ '^\$argon2(id|i|d)\$' THEN
    RAISE EXCEPTION 'PASSWORD_HASH_INVALID' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.email = v_email) THEN
    RAISE EXCEPTION 'EMAIL_TAKEN' USING ERRCODE = 'P0001';
  END IF;

  -- An owner is always also a super admin (as platform_create_user does).
  INSERT INTO public.users (
    id, email, name, phone, password_hash, is_platform_super_admin, is_platform_owner, must_reset_password,
    created_at, updated_at
  )
  VALUES (
    v_id, v_email, v_name, nullif(trim(coalesce(p_phone, '')), ''), p_password_hash,
    coalesce(p_is_platform_super_admin, false) OR coalesce(p_is_platform_owner, false),
    coalesce(p_is_platform_owner, false), true, now(), now()
  );
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.insert_provisioned_user(text, text, text, text, boolean, boolean) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- platform_provision_account
-- ---------------------------------------------------------------------------------------------------------------------
-- p_platform_role: 'NONE' (an academy member; the caller then adds the membership under the academy's context),
-- 'SUPER_ADMIN' or 'PLATFORM_OWNER' (both need the platform owner).
CREATE OR REPLACE FUNCTION public.platform_provision_account(
  p_email text,
  p_name text,
  p_phone text,
  p_password_hash text,
  p_platform_role text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := upper(coalesce(p_platform_role, 'NONE'));
BEGIN
  IF NOT public.is_current_user_super_admin() THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF v_role NOT IN ('NONE', 'SUPER_ADMIN', 'PLATFORM_OWNER') THEN
    RAISE EXCEPTION 'ROLE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_role <> 'NONE' AND NOT public.is_current_user_platform_owner() THEN
    RAISE EXCEPTION 'PLATFORM_OWNER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN public.insert_provisioned_user(
    p_email, p_name, p_phone, p_password_hash, v_role <> 'NONE', v_role = 'PLATFORM_OWNER'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.platform_provision_account(text, text, text, text, text) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- tenant_provision_account
-- ---------------------------------------------------------------------------------------------------------------------
-- p_role: NULL, or 'OWNER' / 'MANAGER' / 'COACH' for a staff membership (branch optional, in this academy).
-- p_player_id / p_guardian_id: a record of this academy that has no account yet; the new account is linked to it.
-- At least one of the three is required.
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
  IF v_role = 'OWNER' AND v_actor_role <> 'OWNER' THEN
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
REVOKE ALL ON FUNCTION public.tenant_provision_account(text, text, text, text, text, uuid, uuid, uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- Runtime privileges
-- ---------------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.platform_provision_account(text, text, text, text, text) TO %I', r);
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION public.tenant_provision_account(text, text, text, text, text, uuid, uuid, uuid) TO %I',
      r
    );
  END LOOP;
END $$;

-- =====================================================================================================================
-- Rollback (forward migration): DROP FUNCTION public.tenant_provision_account(text, text, text, text, text, uuid, uuid,
-- uuid), public.platform_provision_account(text, text, text, text, text),
-- public.insert_provisioned_user(text, text, text, text, boolean, boolean). Accounts already created stay valid.
-- =====================================================================================================================
