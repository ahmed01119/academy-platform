import type { TenantMembershipSummary, TenantRole, UserSummary } from '@academy/shared';
import type { PrismaService } from '../database/prisma.service';

export interface IdentityMembership {
  id: string;
  tenantId: string;
  userId: string;
  role: string;
  status: string;
  branchId: string | null;
  canReviewApplications: boolean;
  canCorrectAttendance: boolean;
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    currency: string;
    logoUrl: string | null;
    brandColor: string | null;
  };
  branch: { id: string; name: string } | null;
}

/** The user behind a request, as the database holds him at this moment. */
export interface RequestIdentity {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  isEmailVerified: boolean;
  isPlatformSuperAdmin: boolean;
  isPlatformOwner: boolean;
  mustResetPassword: boolean;
  sessionVersion: number;
  createdAt: string;
  hasPlayerProfile: boolean;
  hasGuardianProfile: boolean;
  /** ACTIVE memberships only; the academy itself may be suspended. */
  memberships: IdentityMembership[];
}

/**
 * Reads the user, his active memberships and their academies in one database call (public.request_identity, which applies
 * the row-security context of withAuthLookupTransaction). Runs on every signed-in request and is deliberately not cached:
 * a revoked session, a suspended member or a suspended academy is refused on the very next request.
 */
export async function loadRequestIdentity(
  prisma: PrismaService,
  userId: string,
): Promise<RequestIdentity | null> {
  const rows = await prisma.$queryRaw<
    Array<{ identity: RequestIdentity | null }>
  >`SELECT public.request_identity(${userId}::uuid) AS identity`;
  return rows[0]?.identity ?? null;
}

/** The academies the user can work in. K3: memberships of suspended academies give no access. */
export function membershipSummaries(memberships: IdentityMembership[]): TenantMembershipSummary[] {
  return memberships
    .filter((m) => m.status === 'ACTIVE' && m.tenant.status === 'ACTIVE')
    .map((m) => ({
      id: m.id,
      tenantId: m.tenantId,
      tenantName: m.tenant.name,
      tenantSlug: m.tenant.slug,
      tenantCurrency: m.tenant.currency,
      tenantLogoUrl: m.tenant.logoUrl,
      tenantBrandColor: m.tenant.brandColor,
      role: m.role as TenantRole,
      status: m.status as TenantMembershipSummary['status'],
      branchId: m.branchId,
      branchName: m.branch?.name,
      canReviewApplications: m.canReviewApplications,
      canCorrectAttendance: m.canCorrectAttendance,
    }));
}

export function userSummary(user: RequestIdentity): UserSummary {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    isEmailVerified: user.isEmailVerified,
    isPlatformSuperAdmin: user.isPlatformSuperAdmin,
    isPlatformOwner: user.isPlatformOwner,
    mustResetPassword: user.mustResetPassword,
    hasPlayerProfile: user.hasPlayerProfile,
    hasGuardianProfile: user.hasGuardianProfile,
    createdAt: new Date(user.createdAt).toISOString(),
  };
}
