import { z } from 'zod';

/** The academy's own colour, `#rrggbb`; stored in lower case. */
export const AcademyBrandColorSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, 'The colour must look like #1a2b3c');

/** The accent of one theme: the colour itself, its hover shade and the text drawn on it. */
export interface BrandAccent {
  accent: string;
  hover: string;
  foreground: string;
}

export interface AcademyPalette {
  light: BrandAccent;
  dark: BrandAccent;
}

type Rgb = readonly [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** The least readable surfaces of the two themes the accent is written on (--bg-surface-subtle in globals.css). */
const LIGHT_SURFACE: Rgb = [0xf1, 0xf5, 0xf9];
const DARK_SURFACE: Rgb = [0x14, 0x1e, 0x33];
/** Text on a light accent: the page colour of the dark theme. */
const INK: Rgb = [0x07, 0x0c, 0x18];
/** WCAG AA for normal text. */
const MIN_CONTRAST = 4.5;

function parse(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function format(rgb: Rgb): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  const channel = (i: 0 | 1 | 2) => from[i] + (to[i] - from[i]) * amount;
  return [channel(0), channel(1), channel(2)];
}

function luminance(rgb: Rgb): number {
  const linear = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG contrast ratio of two `#rrggbb` colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  return contrast(parse(a), parse(b));
}

/** The same hue and saturation at another lightness (HSL, 0 to 1), so a lighter red stays red instead of turning pink. */
function withLightness(rgb: Rgb, lightness: number): Rgb {
  const [r, g, b] = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const range = max - min;
  const saturation = range === 0 ? 0 : range / (1 - Math.abs(max + min - 1));
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const base = lightness - chroma / 2;
  const channel = (v: number) =>
    (range === 0 ? lightness : base + ((v - min) / range) * chroma) * 255;
  return [channel(r), channel(g), channel(b)];
}

/** The colour itself when it is readable on the surface, otherwise its nearest darker (or lighter) shade that is. */
function readableOn(color: Rgb, surface: Rgb, change: 'darker' | 'lighter'): Rgb {
  if (contrast(color, surface) >= MIN_CONTRAST) return color;
  const start = (Math.max(...color) + Math.min(...color)) / 510;
  const end = change === 'darker' ? 0 : 1;
  for (let step = 1; step < 100; step += 1) {
    // Rounded first, so the shade that is checked is the one that is shown.
    const shade = parse(format(withLightness(color, start + (end - start) * (step / 100))));
    if (contrast(shade, surface) >= MIN_CONTRAST) return shade;
  }
  return change === 'darker' ? BLACK : WHITE;
}

function accentOf(accent: Rgb, hoverTowards: Rgb): BrandAccent {
  const foreground = contrast(accent, WHITE) >= contrast(accent, INK) ? WHITE : INK;
  return {
    accent: format(accent),
    hover: format(mix(accent, hoverTowards, 0.18)),
    foreground: format(foreground),
  };
}

/**
 * The accents of both themes made from the academy's colour. Any colour is allowed (a yellow logo, a black one): each
 * theme gets the closest shade that stays readable on its pages, with readable text on top.
 */
export function academyPalette(brandColor: string): AcademyPalette {
  const color = parse(brandColor);
  return {
    light: accentOf(readableOn(color, LIGHT_SURFACE, 'darker'), BLACK),
    dark: accentOf(readableOn(color, DARK_SURFACE, 'lighter'), WHITE),
  };
}
