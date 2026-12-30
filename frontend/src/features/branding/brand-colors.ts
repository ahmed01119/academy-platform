import { AcademyBrandColorSchema, academyPalette } from '@academy/shared';
import {
  ACADEMY_BRAND_ATTR,
  ACADEMY_BRAND_STORAGE_KEY,
  ACADEMY_BRAND_VARIABLES,
} from '@/lib/preferences/init-scripts';

/** Values of ACADEMY_BRAND_VARIABLES, in the same order; null when the academy has no (valid) colour. */
export function brandVariableValues(color: string | null | undefined): string[] | null {
  const parsed = AcademyBrandColorSchema.safeParse(color ?? '');
  if (!parsed.success) return null;
  const { light, dark } = academyPalette(parsed.data);
  return [light.accent, light.hover, light.foreground, dark.accent, dark.hover, dark.foreground];
}

/**
 * Colours the whole app with the academy's colour (globals.css reads the variables), or goes back to the platform's.
 * The values are kept for the next visit, so academyBrandInitScript applies them before the first paint.
 */
export function applyBrandColor(color: string | null | undefined): void {
  const root = document.documentElement;
  const values = brandVariableValues(color);
  root.toggleAttribute(ACADEMY_BRAND_ATTR, values !== null);
  ACADEMY_BRAND_VARIABLES.forEach((name, i) => {
    if (values) root.style.setProperty(name, values[i]!);
    else root.style.removeProperty(name);
  });
  try {
    if (values) localStorage.setItem(ACADEMY_BRAND_STORAGE_KEY, JSON.stringify(values));
    else localStorage.removeItem(ACADEMY_BRAND_STORAGE_KEY);
  } catch {
    // Storage unavailable: the colour only appears a moment later on the next visit.
  }
}
