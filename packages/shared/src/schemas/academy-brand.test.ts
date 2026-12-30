import { describe, expect, it } from 'vitest';
import { AcademyBrandColorSchema, academyPalette, contrastRatio } from './academy-brand';

describe('academy brand colour', () => {
  it('accepts #rrggbb only and stores it in lower case', () => {
    expect(AcademyBrandColorSchema.parse(' #C8102E ')).toBe('#c8102e');
    for (const bad of ['red', '#fff', '#12345g', 'c8102e', '#c8102e;background:url(x)', '']) {
      expect(AcademyBrandColorSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('knows the WCAG contrast of black and white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it.each(['#c8102e', '#ffd400', '#000000', '#ffffff', '#0a3bff', '#1b5e20', '#808080', '#ff6f00'])(
    'keeps %s readable in both themes',
    (color) => {
      const { light, dark } = academyPalette(color);
      expect(contrastRatio(light.accent, '#f1f5f9')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark.accent, '#141e33')).toBeGreaterThanOrEqual(4.5);
      for (const accent of [light, dark]) {
        expect(contrastRatio(accent.accent, accent.foreground)).toBeGreaterThanOrEqual(4.4);
        expect(contrastRatio(accent.hover, accent.foreground)).toBeGreaterThanOrEqual(4.4);
      }
    },
  );

  it('keeps a lightened colour vivid', () => {
    const accent = academyPalette('#b91c1c').dark.accent;
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(accent.slice(i, i + 2), 16));
    expect(r! - Math.max(g!, b!)).toBeGreaterThan(130);
  });

  it('does not touch a colour that is already readable', () => {
    expect(academyPalette('#c8102e').light.accent).toBe('#c8102e');
    expect(academyPalette('#ffd400').dark.accent).toBe('#ffd400');
  });
});
