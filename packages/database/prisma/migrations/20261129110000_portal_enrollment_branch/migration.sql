-- Player and guardian portals show the player's branch (owner decision 2026-11-28: players see which academy, branch
-- and group they belong to). The branch came only through a training group, so a player not yet in a group had no
-- branch on screen. Portal users (the player, or a guardian of the child) may now read the child's enrollments and the
-- branch of an active enrollment. Additive: SELECT policies only, no data change.

DROP POLICY IF EXISTS player_enrollments_portal_user ON public.player_enrollments;
CREATE POLICY player_enrollments_portal_user ON public.player_enrollments
  FOR SELECT TO PUBLIC
  USING (
    player_id IN (
      SELECT p.id FROM public.players p
      WHERE p.user_id = public.current_app_user_id()
         OR p.id IN (SELECT g.player_id FROM public.guardians g WHERE g.user_id = public.current_app_user_id())
    )
  );

DROP POLICY IF EXISTS branches_portal_enrollment ON public.branches;
CREATE POLICY branches_portal_enrollment ON public.branches
  FOR SELECT TO PUBLIC
  USING (
    id IN (
      SELECT e.branch_id FROM public.player_enrollments e
      WHERE e.status = 'ACTIVE'
        AND e.player_id IN (
          SELECT p.id FROM public.players p
          WHERE p.user_id = public.current_app_user_id()
             OR p.id IN (SELECT g.player_id FROM public.guardians g WHERE g.user_id = public.current_app_user_id())
        )
    )
  );
