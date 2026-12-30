import { PLATFORM_STAFF_ACADEMY_ROLE, type TenantMembershipSummary } from '@academy/shared';
import type { PrismaService } from '../database/prisma.service';

/**
 * Platform staff inside an academy (owner decision 2026-11-28): the platform owner and platform admins open any
 * academy from the platform and manage it without being its members. This is the stand-in "membership" they act
 * with; what they may do is PLATFORM_STAFF_ACADEMY_PERMISSIONS (they never take attendance).
 */
export interface PlatformStaffFlags {
  id: string;
  isPlatformSuperAdmin?: boolean | null;
  isPlatformOwner?: boolean | null;
}

export function isPlatformStaff(user: PlatformStaffFlags | null | undefined): boolean {
  return Boolean(user?.isPlatformSuperAdmin || user?.isPlatformOwner);
}

const UUID_PATTERN = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** The academy as platform staff see it, or null when it does not exist (or the user is not platform staff). */
export async function platformViewMembership(
  prisma: PrismaService,
  user: PlatformStaffFlags,
  tenantId: string | null | undefined,
): Promise<TenantMembershipSummary | null> {
  if (!isPlatformStaff(user) || !tenantId || !UUID_PATTERN.test(tenantId)) return null;
  const tenant = await prisma.withPlatformAdminTransaction({ actorUserId: user.id }, (tx) =>
    tx.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true, currency: true, logoUrl: true, brandColor: true },
    }),
  );
  if (!tenant) return null;
  return {
    id: tenant.id,
    tenantId: tenant.id,
    tenantName: tenant.name,
    tenantSlug: tenant.slug,
    tenantCurrency: tenant.currency,
    tenantLogoUrl: tenant.logoUrl,
    tenantBrandColor: tenant.brandColor,
    role: PLATFORM_STAFF_ACADEMY_ROLE,
    status: 'ACTIVE',
    branchId: null,
    branchName: null,
    canReviewApplications: false,
    canCorrectAttendance: false,
    platformView: true,
  };
}
