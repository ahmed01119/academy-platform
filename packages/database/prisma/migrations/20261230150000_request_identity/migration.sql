-- Scale (owner request 2026-12-30): who is asking, in one database call.
--
-- Every signed-in request first reads its user, his active memberships and their academies, straight from the database so
-- that a revoked session, a suspended member or a suspended academy is refused at once. That took four calls (BEGIN,
-- context, read, COMMIT) and was the most expensive part of most requests.
--
-- SECURITY INVOKER on purpose: it sets the same transaction-local context the API set before (withAuthLookupTransaction)
-- and reads under the same row-security policies, so it shows nothing the runtime role could not read already, and
-- puts the caller's context back before it returns. It returns NULL for an unknown user, and never the password hash.
CREATE OR REPLACE FUNCTION public.request_identity(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_context text := coalesce(current_setting('app.auth_context', true), '');
  v_actor text := coalesce(current_setting('app.actor_user_id', true), '');
  v_current_actor text := coalesce(current_setting('app.current_actor_user_id', true), '');
  v_identity jsonb;
BEGIN
  PERFORM set_config('app.auth_context', 'auth_discovery', true),
          set_config('app.actor_user_id', p_user_id::text, true),
          set_config('app.current_actor_user_id', p_user_id::text, true);
  v_identity := (
    SELECT jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'name', u.name,
      'phone', u.phone,
      'isEmailVerified', u.is_email_verified,
      'isPlatformSuperAdmin', u.is_platform_super_admin,
      'isPlatformOwner', u.is_platform_owner,
      'mustResetPassword', u.must_reset_password,
      'sessionVersion', u.session_version,
      'createdAt', u.created_at,
      'hasPlayerProfile', EXISTS (SELECT 1 FROM public.players p WHERE p.user_id = u.id),
      'hasGuardianProfile', EXISTS (SELECT 1 FROM public.guardians g WHERE g.user_id = u.id),
      'memberships', COALESCE((
        -- ACTIVE only: row security hides the academy of any other membership.
        SELECT jsonb_agg(jsonb_build_object(
                 'id', m.id,
                 'tenantId', m.tenant_id,
                 'userId', m.user_id,
                 'role', m.role,
                 'status', m.status,
                 'branchId', m.branch_id,
                 'canReviewApplications', m.can_review_applications,
                 'canCorrectAttendance', m.can_correct_attendance,
                 'tenant', jsonb_build_object(
                   'id', t.id, 'name', t.name, 'slug', t.slug, 'status', t.status,
                   'currency', t.currency, 'logoUrl', t.logo_url, 'brandColor', t.brand_color),
                 'branch', CASE WHEN b.id IS NULL THEN NULL ELSE jsonb_build_object('id', b.id, 'name', b.name) END
               ) ORDER BY m.created_at, m.id)
        FROM public.tenant_memberships m
        JOIN public.tenants t ON t.id = m.tenant_id
        LEFT JOIN public.branches b ON b.tenant_id = m.tenant_id AND b.id = m.branch_id
        WHERE m.user_id = u.id AND m.status = 'ACTIVE'
      ), '[]'::jsonb))
    FROM public.users u
    WHERE u.id = p_user_id
  );
  -- Back to the caller's own context: nothing more is readable afterwards, also inside a longer transaction.
  PERFORM set_config('app.auth_context', v_context, true),
          set_config('app.actor_user_id', v_actor, true),
          set_config('app.current_actor_user_id', v_current_actor, true);
  RETURN v_identity;
END
$$;
-- Executable by everyone (the default): as SECURITY INVOKER it gives its caller no access of its own.

-- Rollback (forward migration, after the API version that calls it is gone): DROP FUNCTION public.request_identity(uuid);
