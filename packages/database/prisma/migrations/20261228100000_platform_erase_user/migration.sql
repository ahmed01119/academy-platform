-- Owner decision 2026-12-28: the platform owner can erase an account for good.
--
-- Erasing keeps the history (attendance, payments, evaluations, audit) and removes the person: the name becomes
-- "حساب محذوف", the e-mail a unique placeholder (so the real address can be used again), the phone, the password and every
-- pending link are cleared, the account is suspended and its sessions end. Academy memberships are revoked, coach
-- assignments and branch management removed, player / guardian records unlinked (they stay with the academy) and the
-- person's notifications deleted. Everything happens in one transaction; it cannot be undone.
--
-- Additive: one nullable column and one function. No existing row changes until the function is called.

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS erased_at timestamptz(3);

CREATE OR REPLACE FUNCTION public.platform_erase_user(p_target_user_id uuid, p_reason text)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := public.current_app_user_id();
  v_owner boolean;
  v_super boolean;
  v_erased timestamptz;
  v_email text;
  v_now timestamptz := now();
BEGIN
  -- Platform owner only (owner decision 2026-12-28).
  IF NOT public.is_current_user_platform_owner() THEN
    RAISE EXCEPTION 'PLATFORM_OWNER_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id = v_actor THEN
    RAISE EXCEPTION 'CANNOT_ERASE_SELF' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'ERASE_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT u.is_platform_owner, u.is_platform_super_admin, u.erased_at, u.email
    INTO v_owner, v_super, v_erased, v_email
  FROM public.users u WHERE u.id = p_target_user_id FOR UPDATE;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_erased IS NOT NULL THEN
    RAISE EXCEPTION 'USER_ALREADY_ERASED' USING ERRCODE = '22023';
  END IF;
  -- A platform owner or administrator loses that role first (Governance / Ownership), then can be erased.
  IF v_owner OR v_super THEN
    RAISE EXCEPTION 'CANNOT_ERASE_PLATFORM_STAFF' USING ERRCODE = '42501';
  END IF;

  UPDATE public.users u
  SET email = 'erased+' || replace(u.id::text, '-', '') || '@erased.invalid',
      name = 'حساب محذوف',
      phone = NULL,
      -- Not a valid argon2 hash: no password can ever match it.
      password_hash = '!erased',
      is_email_verified = false,
      email_verification_token = NULL,
      email_verification_expires_at = NULL,
      password_reset_token = NULL,
      password_reset_expires_at = NULL,
      password_reset_link_token = NULL,
      onboarding_token = NULL,
      onboarding_expires_at = NULL,
      redemption_challenge = NULL,
      redemption_expires_at = NULL,
      must_reset_password = false,
      is_suspended = true,
      suspended_reason = 'Account erased',
      session_version = u.session_version + 1,
      erased_at = v_now,
      updated_at = v_now
  WHERE u.id = p_target_user_id;

  UPDATE public.refresh_tokens SET is_revoked = true WHERE user_id = p_target_user_id AND NOT is_revoked;
  UPDATE public.tenant_memberships
     SET status = 'REVOKED', updated_at = v_now
   WHERE user_id = p_target_user_id AND status <> 'REVOKED';
  -- Invitations still waiting for the person's real address are withdrawn.
  UPDATE public.invitations SET status = 'REVOKED'
   WHERE status = 'PENDING' AND lower(email) = lower(v_email);
  DELETE FROM public.group_coaches WHERE coach_user_id = p_target_user_id;
  UPDATE public.branches SET manager_user_id = NULL, updated_at = v_now WHERE manager_user_id = p_target_user_id;
  UPDATE public.players SET user_id = NULL, updated_at = v_now WHERE user_id = p_target_user_id;
  UPDATE public.guardians SET user_id = NULL, updated_at = v_now WHERE user_id = p_target_user_id;
  DELETE FROM public.app_notifications WHERE user_id = p_target_user_id;

  RETURN v_now;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_erase_user(uuid, text) FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.platform_erase_user(uuid, text) TO %I', r);
  END LOOP;
END $$;

-- Rollback (forward migration): DROP FUNCTION public.platform_erase_user(uuid, text);
--   ALTER TABLE public.users DROP COLUMN erased_at;  (erased accounts stay erased: their data is gone)
