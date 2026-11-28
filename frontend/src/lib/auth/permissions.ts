import {
  hasPermission,
  Permission,
  PLATFORM_STAFF_ACADEMY_PERMISSIONS,
  type TenantMembershipSummary,
  type TenantRole,
  type UserSummary,
} from '@academy/shared';

/**
 * What the signed-in user may do in the active academy, from the same RBAC matrix the API enforces
 * (`ROLE_PERMISSIONS`, documented in docs/security/ROLE_PERMISSION_MATRIX.md).
 *
 * Use it to decide what to SHOW (menu items, pages, buttons). It is never a security boundary: every request is
 * authorized again by the API (PermissionsGuard), so hiding something here only spares the user a 403.
 *
 *  - Platform super admins / owners: PLATFORM_STAFF_ACADEMY_PERMISSIONS (everything except taking attendance and
 *    handling money) unless they are a real member of the open academy.
 *  - Academy members: their role's permissions; a COACH also reviews join requests when the membership is delegated
 *    (`canReviewApplications`), exactly like PermissionsGuard.
 *  - Players, guardians, signed-out users: no academy permissions.
 */
export function can(
  user: UserSummary | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
  permission: Permission,
): boolean {
  if (!user) return false;
  const isPlatformStaff = Boolean(user.isPlatformSuperAdmin || user.isPlatformOwner);
  // Platform staff inside an academy they opened from the platform, or with no academy open: the platform-staff list
  // (owner decision 2026-11-28: they manage everything but never take attendance or handle money). A real membership
  // keeps its role.
  if (isPlatformStaff && (!activeTenant || activeTenant.platformView)) {
    return PLATFORM_STAFF_ACADEMY_PERMISSIONS.includes(permission);
  }
  if (!activeTenant || activeTenant.status !== 'ACTIVE') return false;
  const role = activeTenant.role as TenantRole;
  if (
    permission === Permission.PLAYER_APPLICATION_REVIEW &&
    role === 'COACH' &&
    Boolean(activeTenant.canReviewApplications)
  ) {
    return true;
  }
  return hasPermission(role, permission);
}

/** True when the user holds at least one of the permissions. */
export function canAny(
  user: UserSummary | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
  permissions: readonly Permission[],
): boolean {
  return permissions.some((permission) => can(user, activeTenant, permission));
}

/** True when the user holds every one of the permissions (a page whose data needs two permissions). */
export function canAll(
  user: UserSummary | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
  permissions: readonly Permission[],
): boolean {
  return permissions.every((permission) => can(user, activeTenant, permission));
}
