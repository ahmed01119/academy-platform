import type { PrismaService } from '../modules/database/prisma.service';

/** What an academy's e-mails and portals show besides its name. */
export interface AcademyBrand {
  logoUrl?: string | null;
  brandColor?: string | null;
}

/** The columns an academy's e-mail needs. */
export const ACADEMY_BRAND_SELECT = { name: true, logoUrl: true, brandColor: true } as const;

/**
 * The brand of an active academy, for an e-mail sent without that academy's context (tenants is protected by RLS).
 * Null when it cannot be read: an e-mail is never held back for its looks.
 */
export async function loadAcademyBrand(
  prisma: Pick<PrismaService, '$queryRaw'>,
  tenantId: string,
): Promise<AcademyBrand | null> {
  try {
    const [brand] = await prisma.$queryRaw<AcademyBrand[]>`
      SELECT logo_url AS "logoUrl", brand_color AS "brandColor" FROM public.academy_brand(${tenantId}::uuid)`;
    return brand ?? null;
  } catch {
    return null;
  }
}
