-- Owner decision 2026-12-31: a guardian is told when his child attended, came late or was absent, and when a
-- subscription is about to renew; in the app and, on the devices he allows, as a phone notification (Web Push).
--
-- Additive: one nullable column, one unique index, one table, two functions, one trigger. Existing rows are untouched.

-- What a notification is about, so the same news never reaches a person twice (retries, the hourly catch-up, two API
-- instances). NULL for every other notification.
ALTER TABLE "app_notifications" ADD COLUMN "dedupe_key" TEXT;
CREATE UNIQUE INDEX "app_notifications_user_id_dedupe_key_key" ON "app_notifications"("user_id", "dedupe_key");

-- A browser or phone a user allowed. The endpoint is a secret address given by the browser's push service.
CREATE TABLE "push_subscriptions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'ar',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");

ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "push_subscriptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY push_subscriptions_owner ON "push_subscriptions"
  FOR ALL
  USING ("user_id" = (SELECT public.current_app_user_id()));

-- Saves this device for the signed-in user. A device belongs to one account: on a shared phone it moves to whoever
-- allowed notifications last. The ten newest devices of a user are kept.
CREATE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_locale text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := public.current_app_user_id();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'PUSH_USER_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_endpoint !~ '^https://' OR length(p_endpoint) > 2000 OR length(p_p256dh) > 200 OR length(p_auth) > 100 THEN
    RAISE EXCEPTION 'PUSH_SUBSCRIPTION_INVALID' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.push_subscriptions (id, user_id, endpoint, p256dh, auth, locale)
  VALUES (gen_random_uuid(), v_user, p_endpoint, p_p256dh, p_auth, CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, locale = EXCLUDED.locale,
        created_at = now();
  DELETE FROM public.push_subscriptions
   WHERE id IN (SELECT id FROM public.push_subscriptions WHERE user_id = v_user
                ORDER BY created_at DESC, id OFFSET 10);
END;
$$;

-- Notifies the guardian accounts of the given players: p_items = [{player_id, type, title, body, key}]. Only players of
-- the academy the sender is working in, only their linked guardians, and only news not sent before. Returns one row per
-- new notification and device (endpoint is NULL when the guardian has none).
CREATE FUNCTION public.notify_player_guardians(p_tenant_id uuid, p_items jsonb)
RETURNS TABLE (user_id uuid, title text, body text, href text, endpoint text, p256dh text, auth text, locale text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_sender uuid := public.current_app_user_id();
BEGIN
  IF v_sender IS NULL OR p_tenant_id IS NULL OR public.current_app_tenant_id() IS DISTINCT FROM p_tenant_id
     OR NOT EXISTS (
       SELECT 1 FROM public.users u
       WHERE u.id = v_sender AND NOT u.is_suspended
         AND (u.is_platform_super_admin OR u.is_platform_owner OR EXISTS (
           SELECT 1 FROM public.tenant_memberships m
           WHERE m.tenant_id = p_tenant_id AND m.user_id = v_sender AND m.status = 'ACTIVE'))
     ) THEN
    RAISE EXCEPTION 'NOTIFICATION_NOT_PERMITTED' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH items AS (
    SELECT i.player_id, i.type, i.title, i.body, i.key
    FROM jsonb_to_recordset(p_items) AS i(player_id uuid, type text, title text, body text, key text)
    WHERE coalesce(trim(i.title), '') <> '' AND coalesce(trim(i.body), '') <> '' AND coalesce(i.key, '') <> ''
  ), created AS (
    INSERT INTO public.app_notifications AS n (id, user_id, tenant_id, type, title, body, href, created_at, dedupe_key)
    SELECT gen_random_uuid(), g.user_id, p_tenant_id, i.type::public."NotificationType", left(trim(i.title), 200),
           left(trim(i.body), 2000), '/guardian', now(), left(i.key, 200)
    FROM items i
    JOIN (SELECT DISTINCT gu.player_id, gu.user_id FROM public.guardians gu
          WHERE gu.tenant_id = p_tenant_id AND gu.user_id IS NOT NULL) g ON g.player_id = i.player_id
    JOIN public.users u ON u.id = g.user_id AND NOT u.is_suspended
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING n.user_id, n.title, n.body, n.href
  )
  SELECT c.user_id, c.title, c.body, c.href, s.endpoint, s.p256dh, s.auth, s.locale
  FROM created c
  LEFT JOIN public.push_subscriptions s ON s.user_id = c.user_id;
END;
$$;

-- A suspended or erased account keeps no device.
CREATE FUNCTION public.drop_push_subscriptions_of_suspended_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.push_subscriptions WHERE user_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER users_suspended_drop_push
  AFTER UPDATE OF is_suspended ON public.users
  FOR EACH ROW WHEN (NEW.is_suspended)
  EXECUTE FUNCTION public.drop_push_subscriptions_of_suspended_user();

REVOKE ALL ON FUNCTION public.save_push_subscription(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_player_guardians(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.drop_push_subscriptions_of_suspended_user() FROM PUBLIC;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    -- Its own devices only (row security): seen and removed directly, saved through the function.
    EXECUTE format('REVOKE ALL ON TABLE public.push_subscriptions FROM %I', r);
    EXECUTE format('GRANT SELECT, DELETE ON TABLE public.push_subscriptions TO %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.save_push_subscription(text, text, text, text) TO %I', r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.notify_player_guardians(uuid, jsonb) TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration, after the API version that uses it is gone):
--   DROP TRIGGER users_suspended_drop_push ON public.users; DROP FUNCTION public.drop_push_subscriptions_of_suspended_user();
--   DROP FUNCTION public.notify_player_guardians(uuid, jsonb); DROP FUNCTION public.save_push_subscription(text, text, text, text);
--   DROP TABLE public.push_subscriptions; ALTER TABLE public.app_notifications DROP COLUMN dedupe_key;
