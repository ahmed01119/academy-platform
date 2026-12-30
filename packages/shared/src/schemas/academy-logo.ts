import { z } from 'zod';

/** Largest logo the API stores. The browser shrinks the chosen picture well below this before sending it. */
export const ACADEMY_LOGO_MAX_BYTES = 300 * 1024;

/** Raster images only: an SVG can carry scripts. */
export const ACADEMY_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type AcademyLogoType = (typeof ACADEMY_LOGO_TYPES)[number];

/** A logo as the browser sends it: `data:image/png;base64,...`. */
export const AcademyLogoDataUrlSchema = z
  .string()
  .max(Math.ceil(ACADEMY_LOGO_MAX_BYTES / 3) * 4 + 64, 'The logo is too large')
  .regex(
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
    'The logo must be a PNG, JPEG or WebP image',
  );

export const UpdateAcademyLogoSchema = z.object({ logo: AcademyLogoDataUrlSchema });
export type UpdateAcademyLogo = z.infer<typeof UpdateAcademyLogoSchema>;

/** Answer of PUT / DELETE /tenants/logo. */
export interface AcademyLogoResult {
  logoUrl: string | null;
}
