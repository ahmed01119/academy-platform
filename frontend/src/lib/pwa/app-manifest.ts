import { AcademyBrandColorSchema, academyPalette } from '@academy/shared';

/** The academy an installed app is named after. */
export interface AppAcademy {
  name: string;
  /** Id of its uploaded logo; null: the Sportexus icon stays. */
  logoId: string | null;
  color: string | null;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LOGO_PATH = /^\/v1\/academy-logos\/([0-9a-f-]{36})$/i;
/** Longest academy name accepted at registration. */
const MAX_NAME = 100;

export function isLogoId(value: string): boolean {
  return UUID.test(value);
}

/** The id in a stored logo address; null for no logo, or a link kept elsewhere from before uploads. */
export function logoIdOf(logoUrl: string | null | undefined): string | null {
  const id = LOGO_PATH.exec(logoUrl ?? '')?.[1];
  return id && isLogoId(id) ? id : null;
}

/**
 * The square PNG icon made from a logo (src/app/academy-icon). `maskable` leaves room for the round or squared shape
 * Android cuts it to.
 */
export function academyIconPath(logoId: string, size: number, maskable = false): string {
  return `/academy-icon/${logoId}?size=${size}${maskable ? '&maskable=1' : ''}`;
}

/** Everything the manifest needs is in its address: browsers ask for it without cookies. */
export function manifestPath(academy: AppAcademy | null): string {
  if (!academy) return '/manifest.webmanifest';
  const query = new URLSearchParams({ name: academy.name });
  if (academy.logoId) query.set('logo', academy.logoId);
  if (academy.color) query.set('color', academy.color);
  return `/manifest.webmanifest?${query.toString()}`;
}

export function readManifestQuery(query: URLSearchParams): AppAcademy | null {
  const name = (query.get('name') ?? '')
    .replace(/\p{Cc}/gu, ' ')
    .trim()
    .slice(0, MAX_NAME);
  if (!name) return null;
  const logo = query.get('logo') ?? '';
  const color = AcademyBrandColorSchema.safeParse(query.get('color') ?? '');
  return { name, logoId: isLogoId(logo) ? logo : null, color: color.success ? color.data : null };
}

/** The web app manifest: the platform's, or an academy's name, logo and colour on the same app. */
export function buildManifest(academy: AppAcademy | null) {
  const logoId = academy?.logoId;
  const icon = (size: 192 | 512, purpose: 'any' | 'maskable') => ({
    src: logoId
      ? academyIconPath(logoId, size, purpose === 'maskable')
      : purpose === 'maskable'
        ? `/icon-maskable-${size}.png`
        : `/icon-${size}.png`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  });
  const shortcutIcons = [{ src: icon(192, 'any').src, sizes: '192x192', type: 'image/png' }];
  return {
    // The same id for every academy: an app already installed takes the academy's look instead of a second copy.
    id: '/',
    name: academy?.name ?? 'Sportexus | One Platform. Every Academy.',
    short_name: academy?.name ?? 'Sportexus',
    description: 'Sportexus — Sports Academy Management Platform | منصة واحدة. لكل أكاديمية.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0F172A',
    theme_color: academy?.color ? academyPalette(academy.color).light.accent : '#0A3BFF',
    lang: 'ar',
    dir: 'auto',
    categories: ['sports', 'business', 'productivity'],
    icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')],
    shortcuts: [
      {
        name: 'ماسح الحضور السريع',
        short_name: 'الماسح',
        description: 'تسجيل حضور الحصص التدريبية بالباركود',
        url: '/attendance/scanner',
        icons: shortcutIcons,
      },
      {
        name: 'لوحة التحكم',
        short_name: 'الرئيسية',
        description: 'متابعة مؤشرات الأكاديمية والعمليات',
        url: '/dashboard',
        icons: shortcutIcons,
      },
    ],
  };
}
