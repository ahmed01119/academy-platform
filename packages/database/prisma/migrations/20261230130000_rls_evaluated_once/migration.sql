-- Row security conditions are evaluated once per statement instead of once per row. No rule changes: the same people see
-- and change the same rows (packages/database/tests/rls-performance-boundaries.sql; every row visible to every user was
-- compared before and after).
--
-- Why: the portal policies read `group_members` without a filter (`group_id IN (SELECT gm.group_id FROM group_members)`),
-- so one request of one academy scanned the members of every academy, and nested policies multiplied it. With 1,000
-- academies a coach waited 9 seconds for every request. `is_current_user_super_admin()` also ran a query for each row.
--
-- How: `(SELECT f())` is computed once and reused, and `= ANY (array)` can use the index of the column.
-- When adding a policy keep both habits: wrap the context functions in (SELECT ...), and never read another table there
-- without a condition on the current user or academy.

-- The players the current user follows in the portals: himself, and the children he is a guardian of.
CREATE OR REPLACE FUNCTION public.current_app_player_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
AS $$
  SELECT ARRAY(
    SELECT p.id FROM public.players p WHERE p.user_id = (SELECT public.current_app_user_id())
    UNION
    SELECT g.player_id FROM public.guardians g WHERE g.user_id = (SELECT public.current_app_user_id())
  );
$$;

-- The training groups of those players.
CREATE OR REPLACE FUNCTION public.current_app_portal_group_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
AS $$
  SELECT ARRAY(
    SELECT DISTINCT gm.group_id FROM public.group_members gm
    WHERE gm.player_id = ANY ((SELECT public.current_app_player_ids())::uuid[])
  );
$$;

ALTER POLICY academy_applications_applicant ON public.academy_applications
  USING (applicant_user_id = (SELECT public.current_app_user_id()));
ALTER POLICY academy_applications_platform_admin ON public.academy_applications
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY academy_fin_tx_tenant_isolation ON public.academy_financial_transactions
  USING (tenant_id = (SELECT public.current_app_tenant_id()) OR (SELECT public.is_current_user_super_admin()) OR player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]));
ALTER POLICY academy_logos_platform_admin ON public.academy_logos
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY academy_logos_tenant ON public.academy_logos
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY academy_payouts_read ON public.academy_payouts
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (SELECT public.is_current_user_super_admin()));
ALTER POLICY app_notifications_owner ON public.app_notifications
  USING (user_id = (SELECT public.current_app_user_id()));
ALTER POLICY app_notifications_platform_admin ON public.app_notifications
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY tenant_isolation_attendance_change_requests ON public.attendance_change_requests
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY attendance_corrections_tenant_select ON public.attendance_corrections
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY tenant_isolation_attendance_events ON public.attendance_events
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY attendance_idempotency_tenant_delete ON public.attendance_idempotency
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_idempotency_tenant_select ON public.attendance_idempotency
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_idempotency_tenant_update ON public.attendance_idempotency
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_records_platform_super_admin ON public.attendance_records
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY attendance_records_portal_user ON public.attendance_records
  USING (player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]));
ALTER POLICY attendance_records_tenant_delete ON public.attendance_records
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_records_tenant_select ON public.attendance_records
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_records_tenant_update ON public.attendance_records
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_sessions_platform_super_admin ON public.attendance_sessions
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY attendance_sessions_portal_group ON public.attendance_sessions
  USING (group_id = ANY ((SELECT public.current_app_portal_group_ids())::uuid[]));
ALTER POLICY attendance_sessions_portal_user ON public.attendance_sessions
  USING (id = ANY (ARRAY(
    SELECT ar.session_id FROM public.attendance_records ar WHERE ar.player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]))));
ALTER POLICY attendance_sessions_tenant_delete ON public.attendance_sessions
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_sessions_tenant_select ON public.attendance_sessions
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY attendance_sessions_tenant_update ON public.attendance_sessions
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY audit_logs_platform_super_admin ON public.audit_logs
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY audit_logs_tenant_isolation ON public.audit_logs
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY branches_auth_discovery ON public.branches
  USING ((SELECT public.current_app_tenant_id()) IS NULL AND id = ANY (ARRAY(
    SELECT tm.branch_id FROM public.tenant_memberships tm
    WHERE tm.user_id = (SELECT public.current_app_user_id()) AND tm.status = 'ACTIVE' AND tm.branch_id IS NOT NULL)));
ALTER POLICY branches_platform_super_admin ON public.branches
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY branches_portal_enrollment ON public.branches
  USING (id = ANY (ARRAY(
    SELECT e.branch_id FROM public.player_enrollments e
    WHERE e.status = 'ACTIVE' AND e.player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]))));
ALTER POLICY branches_portal_user ON public.branches
  USING (id = ANY (ARRAY(
    SELECT tg.branch_id FROM public.training_groups tg WHERE tg.id = ANY ((SELECT public.current_app_portal_group_ids())::uuid[]))));
ALTER POLICY branches_tenant_isolation ON public.branches
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY evaluation_templates_platform_super_admin ON public.evaluation_templates
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY tenant_isolation_evaluation_templates ON public.evaluation_templates
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY group_coaches_portal_user ON public.group_coaches
  USING (group_id = ANY ((SELECT public.current_app_portal_group_ids())::uuid[]));
ALTER POLICY tenant_isolation_group_coaches ON public.group_coaches
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY group_members_portal_user ON public.group_members
  USING (player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]));
ALTER POLICY tenant_isolation_group_members ON public.group_members
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY guardians_platform_super_admin ON public.guardians
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY guardians_portal_user ON public.guardians
  USING (user_id = (SELECT public.current_app_user_id()));
ALTER POLICY guardians_tenant_delete ON public.guardians
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY guardians_tenant_select ON public.guardians
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY guardians_tenant_update ON public.guardians
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY invitations_tenant_delete ON public.invitations
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY invitations_tenant_select ON public.invitations
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY invitations_tenant_update ON public.invitations
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY online_payments_access ON public.online_payments
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (payer_user_id = (SELECT public.current_app_user_id())) OR (SELECT public.is_current_user_super_admin()) OR ((SELECT current_setting('app.auth_context', true)) = 'payment_webhook'));
ALTER POLICY announcements_super_admin ON public.platform_announcements
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY player_enrollments_portal_user ON public.player_enrollments
  USING (player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]));
ALTER POLICY player_enrollments_tenant_delete ON public.player_enrollments
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY player_enrollments_tenant_select ON public.player_enrollments
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY player_enrollments_tenant_update ON public.player_enrollments
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY player_evaluations_platform_super_admin ON public.player_evaluations
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY player_evaluations_portal_user ON public.player_evaluations
  USING (is_published = true AND player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]));
ALTER POLICY tenant_isolation_player_evaluations ON public.player_evaluations
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY player_registration_requests_applicant ON public.player_registration_requests
  USING (applicant_user_id = (SELECT public.current_app_user_id()));
ALTER POLICY player_registration_requests_platform_super_admin ON public.player_registration_requests
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY player_registration_requests_tenant ON public.player_registration_requests
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY player_sub_plans_tenant_isolation ON public.player_subscription_plans
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (SELECT public.is_current_user_super_admin()));
ALTER POLICY player_subs_tenant_isolation ON public.player_subscriptions
  USING (tenant_id = (SELECT public.current_app_tenant_id()) OR (SELECT public.is_current_user_super_admin()) OR player_id = ANY ((SELECT public.current_app_player_ids())::uuid[]));
ALTER POLICY players_platform_super_admin ON public.players
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY players_portal_user ON public.players
  USING (user_id = (SELECT public.current_app_user_id()) OR id = ANY (ARRAY(
    SELECT g.player_id FROM public.guardians g WHERE g.user_id = (SELECT public.current_app_user_id()))));
ALTER POLICY players_tenant_delete ON public.players
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY players_tenant_select ON public.players
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY players_tenant_update ON public.players
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY saas_invoices_super_admin_write ON public.saas_invoices
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY saas_invoices_tenant_isolation ON public.saas_invoices
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (SELECT public.is_current_user_super_admin()));
ALTER POLICY saas_plans_super_admin ON public.saas_plans
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY schedule_exceptions_portal_user ON public.schedule_exceptions
  USING (group_id = ANY ((SELECT public.current_app_portal_group_ids())::uuid[]));
ALTER POLICY tenant_isolation_schedule_exceptions ON public.schedule_exceptions
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY session_closings_tenant_isolation ON public.session_cashier_closings
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (SELECT public.is_current_user_super_admin()));
ALTER POLICY tenant_memberships_platform_super_admin ON public.tenant_memberships
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY tenant_memberships_tenant_delete ON public.tenant_memberships
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY tenant_memberships_tenant_select ON public.tenant_memberships
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (((SELECT public.current_app_tenant_id()) IS NULL) AND ((SELECT public.current_app_user_id()) IS NOT NULL) AND (user_id = (SELECT public.current_app_user_id()))));
ALTER POLICY tenant_memberships_tenant_update ON public.tenant_memberships
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY tenant_sports_tenant_isolation ON public.tenant_sports
  USING (tenant_id = (SELECT public.current_app_tenant_id()));
ALTER POLICY tenant_subscriptions_super_admin_write ON public.tenant_subscriptions
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY tenant_subscriptions_tenant_isolation ON public.tenant_subscriptions
  USING ((tenant_id = (SELECT public.current_app_tenant_id())) OR (SELECT public.is_current_user_super_admin()));
ALTER POLICY tenants_auth_discovery ON public.tenants
  USING ((SELECT public.current_app_tenant_id()) IS NULL AND id = ANY (ARRAY(
    SELECT tm.tenant_id FROM public.tenant_memberships tm
    WHERE tm.user_id = (SELECT public.current_app_user_id()) AND tm.status = 'ACTIVE')));
ALTER POLICY tenants_platform_super_admin ON public.tenants
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY tenants_portal_user ON public.tenants
  USING (id = ANY (ARRAY(
    SELECT p.tenant_id FROM public.players p WHERE p.user_id = (SELECT public.current_app_user_id())
    UNION
    SELECT g.tenant_id FROM public.guardians g WHERE g.user_id = (SELECT public.current_app_user_id()))));
ALTER POLICY tenants_runtime_isolation ON public.tenants
  USING (id = (SELECT public.current_app_tenant_id()));
ALTER POLICY tenants_runtime_update ON public.tenants
  USING (id = (SELECT public.current_app_tenant_id()));
ALTER POLICY tenant_isolation_training_groups ON public.training_groups
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY training_groups_platform_super_admin ON public.training_groups
  USING ((SELECT public.is_current_user_super_admin()));
ALTER POLICY training_groups_portal_user ON public.training_groups
  USING (id = ANY ((SELECT public.current_app_portal_group_ids())::uuid[]));
ALTER POLICY tenant_isolation_training_schedules ON public.training_schedules
  USING (tenant_id = (SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
ALTER POLICY training_schedules_portal_user ON public.training_schedules
  USING (group_id = ANY ((SELECT public.current_app_portal_group_ids())::uuid[]));

