-- Owner request 2026-12-31: every person's own notifications reach his phone, not the guardians' only.
--
-- Additive: one read function. No table and no row changes, and the previous API version keeps working on this schema.
--
-- The devices of the people the given notifications were made for, to send right after creating them: row security shows a
-- device to its owner only, and the sender is somebody else. Only for notifications made in the last ten minutes, whose
-- random ids only their maker knows; never for a suspended account.
CREATE FUNCTION public.notification_devices(p_notification_ids uuid[])
RETURNS TABLE (user_id uuid, title text, body text, href text, endpoint text, p256dh text, auth text, locale text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT n.user_id, n.title, n.body, n.href, s.endpoint, s.p256dh, s.auth, s.locale
  FROM public.app_notifications n
  JOIN public.users u ON u.id = n.user_id AND NOT u.is_suspended
  JOIN public.push_subscriptions s ON s.user_id = n.user_id
  WHERE n.id = ANY (p_notification_ids)
    AND n.created_at > now() - interval '10 minutes'
    AND public.current_app_user_id() IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.notification_devices(uuid[]) FROM PUBLIC;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.notification_devices(uuid[]) TO %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration): DROP FUNCTION public.notification_devices(uuid[]);
