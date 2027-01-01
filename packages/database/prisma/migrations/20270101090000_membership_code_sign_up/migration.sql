-- Owner request 2027-01-01: a player the academy already registered signs up with the membership code on their card, and
-- the new account opens the same record at once.
--
-- Additive: a column default, codes for the players who have none, and two functions. The codes already printed on cards
-- stay as they are. The previous API version keeps working on this schema.

-- 1. Every player has a code from the start (it used to be made only when somebody opened the QR card).
ALTER TABLE public.players ALTER COLUMN membership_number
  SET DEFAULT ('MEM-' || upper(left(gen_random_uuid()::text, 8)));

UPDATE public.players
SET membership_number = 'MEM-' || upper(left(gen_random_uuid()::text, 8))
WHERE nullif(trim(membership_number), '') IS NULL;

-- 2. The player a code belongs to, in one active academy: capitals, spaces and dashes do not matter. Nothing for a short
-- hand-made number, or for one that two players share. The caller compares the name; the phones never leave the database.
CREATE FUNCTION public.membership_code_player(p_tenant_id uuid, p_code text)
RETURNS TABLE (player_id uuid, first_name text, last_name text, has_account boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH typed AS (SELECT regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g') AS code),
  found AS (
    SELECT p.id, p.first_name, p.last_name, p.user_id, count(*) OVER () AS n
    FROM public.players p
    JOIN public.tenants t ON t.id = p.tenant_id AND t.status = 'ACTIVE'
    CROSS JOIN typed
    WHERE p.tenant_id = p_tenant_id
      AND length(typed.code) >= 8
      AND regexp_replace(upper(p.membership_number), '[^A-Z0-9]', '', 'g') = typed.code
  )
  SELECT f.id, f.first_name, f.last_name, f.user_id IS NOT NULL
  FROM found f
  WHERE f.n = 1
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.current_app_user_id() AND NOT u.is_suspended);
$$;

-- 3. Links the current account to that player (PLAYER) or to the child's guardian record (GUARDIAN). The card shows the
-- code and the name, so the phone must also be one the academy has on file; otherwise no row, and the applicant sends an
-- ordinary request that the academy reviews. Writes the audit entry and tells the academy's managers.
CREATE FUNCTION public.redeem_membership_code(
  p_tenant_id uuid, p_code text, p_requester_type text, p_phone_tail text
)
RETURNS TABLE (player_id uuid, tenant_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := public.current_app_user_id();
  v_actor_name text;
  v_tenant_name text;
  v_player uuid;
  v_player_name text;
  v_current uuid;
  v_record uuid;
BEGIN
  SELECT u.name INTO v_actor_name FROM public.users u WHERE u.id = v_actor AND NOT u.is_suspended;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICANT_NOT_PERMITTED' USING ERRCODE = '42501';
  END IF;
  IF p_requester_type NOT IN ('PLAYER', 'GUARDIAN') THEN
    RAISE EXCEPTION 'REQUESTER_TYPE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_phone_tail, '') !~ '^[0-9]{10}$' THEN
    RETURN;
  END IF;

  SELECT m.player_id INTO v_player FROM public.membership_code_player(p_tenant_id, p_code) m;
  IF v_player IS NULL THEN
    RETURN;
  END IF;
  SELECT p.user_id, trim(p.first_name || ' ' || p.last_name), t.name INTO v_current, v_player_name, v_tenant_name
  FROM public.players p JOIN public.tenants t ON t.id = p.tenant_id
  WHERE p.id = v_player FOR UPDATE OF p;

  IF p_requester_type = 'PLAYER' THEN
    IF v_current IS NOT NULL THEN
      RAISE EXCEPTION 'RECORD_ALREADY_LINKED' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.players p WHERE p.user_id = v_actor) THEN
      RAISE EXCEPTION 'PLAYER_PROFILE_EXISTS' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.players p SET user_id = v_actor, updated_at = now()
    WHERE p.id = v_player
      AND (right(regexp_replace(p.emergency_contact_phone, '[^0-9]', '', 'g'), 10) = p_phone_tail
           OR EXISTS (SELECT 1 FROM public.guardians g
                      WHERE g.player_id = p.id
                        AND right(regexp_replace(g.phone, '[^0-9]', '', 'g'), 10) = p_phone_tail))
    RETURNING p.id INTO v_record;
  ELSE
    UPDATE public.guardians g SET user_id = v_actor, updated_at = now()
    WHERE g.id = (SELECT x.id FROM public.guardians x
                  WHERE x.player_id = v_player AND x.user_id IS NULL
                    AND right(regexp_replace(x.phone, '[^0-9]', '', 'g'), 10) = p_phone_tail
                  ORDER BY x.is_primary DESC, x.created_at LIMIT 1)
      -- One account follows a child once.
      AND NOT EXISTS (SELECT 1 FROM public.guardians y WHERE y.player_id = v_player AND y.user_id = v_actor)
    RETURNING g.id INTO v_record;
  END IF;
  IF v_record IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.audit_logs (id, tenant_id, actor_user_id, action, resource_type, resource_id, created_at)
  VALUES (gen_random_uuid(), p_tenant_id, v_actor, 'ACCOUNT_LINKED_BY_MEMBERSHIP_CODE',
          CASE p_requester_type WHEN 'PLAYER' THEN 'Player' ELSE 'Guardian' END, v_record::text, now());

  INSERT INTO public.app_notifications (id, user_id, tenant_id, type, title, body, href, created_at)
  SELECT gen_random_uuid(), m.user_id, p_tenant_id, 'PLAYER_REGISTRATION', 'Account linked by membership code',
         '"' || left(v_actor_name, 120) || '" signed up with the membership code of "' || left(v_player_name, 120)
           || CASE p_requester_type WHEN 'PLAYER' THEN '" (player).' ELSE '" (guardian).' END,
         '/players/' || v_player::text, now()
  FROM public.tenant_memberships m
  WHERE m.tenant_id = p_tenant_id AND m.status = 'ACTIVE' AND m.role IN ('OWNER', 'MANAGER', 'BRANCH_MANAGER');

  RETURN QUERY SELECT v_player, v_tenant_name;
END;
$$;

REVOKE ALL ON FUNCTION public.membership_code_player(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.redeem_membership_code(uuid, text, text, text) FROM PUBLIC;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.membership_code_player(uuid, text) TO %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.redeem_membership_code(uuid, text, text, text) TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration): DROP FUNCTION public.redeem_membership_code(uuid, text, text, text),
--   public.membership_code_player(uuid, text); ALTER TABLE public.players ALTER COLUMN membership_number DROP DEFAULT;
--   the codes given to players stay.
