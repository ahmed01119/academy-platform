import type { TenantMembershipSummary, UserSummary } from '@academy/shared';

/**
 * The academy and memberships of the signed-in user as the server last confirmed them, so a page opened again shows at
 * once while GET /auth/me confirms the session in the background. Display only: the API authorizes every request itself.
 */
const AUTH_CONTEXT_KEY = 'sportexus_auth_context';

export interface CachedAuthContext {
  activeTenant: TenantMembershipSummary | null;
  memberships: TenantMembershipSummary[];
}

export function saveAuthContext(userId: string, context: CachedAuthContext): void {
  try {
    localStorage.setItem(AUTH_CONTEXT_KEY, JSON.stringify({ userId, ...context }));
  } catch {
    // Ignore storage errors: the next page simply waits for the server.
  }
}

/** Null unless it belongs to this user and to the academy requests are sent for. */
export function readAuthContext(
  user: Pick<UserSummary, 'id'>,
  activeTenantId: string | null,
): CachedAuthContext | null {
  try {
    const raw = localStorage.getItem(AUTH_CONTEXT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as CachedAuthContext & { userId?: string };
    if (saved.userId !== user.id || !Array.isArray(saved.memberships)) return null;
    if ((saved.activeTenant?.tenantId ?? null) !== activeTenantId) return null;
    return { activeTenant: saved.activeTenant ?? null, memberships: saved.memberships };
  } catch {
    return null;
  }
}

export function clearAuthContext(): void {
  try {
    localStorage.removeItem(AUTH_CONTEXT_KEY);
  } catch {
    // Ignore
  }
}

/** Keeps the previous object when nothing changed, so confirming a session does not make every page load again. */
export function keepIfSame<T>(next: T): (prev: T) => T {
  return (prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
}
