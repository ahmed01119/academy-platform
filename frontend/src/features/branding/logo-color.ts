/** Hues are counted in this many groups; the winning group gives the suggested colour. */
const HUE_GROUPS = 24;
/** Side of the small copy of the logo the colours are read from. */
const SAMPLE_SIDE = 64;

function hueOf(r: number, g: number, b: number, max: number, range: number): number {
  const sector =
    max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return sector / 6;
}

/**
 * The strongest real colour of an image (RGBA bytes): transparent, white, black and grey pixels do not count. Null for
 * a black-and-white logo.
 */
export function dominantColor(pixels: ArrayLike<number>): string | null {
  const groups = Array.from({ length: HUE_GROUPS }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let visible = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue;
    visible += 1;
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    if (max < 40 || range < 40) continue;
    const group = groups[Math.floor(hueOf(r, g, b, max, range) * HUE_GROUPS) % HUE_GROUPS]!;
    const weight = range / 255;
    group.weight += weight;
    group.r += r * weight;
    group.g += g * weight;
    group.b += b * weight;
  }
  const best = groups.reduce((a, b) => (b.weight > a.weight ? b : a));
  // A few stray pixels (the edge of a grey drawing) are not the logo's colour.
  if (best.weight < visible * 0.01 || best.weight === 0) return null;
  const hex = (sum: number) =>
    Math.round(sum / best.weight)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
}

/** The colour suggested for an academy from its logo; null when the logo has none or cannot be read. */
export async function readLogoColor(logoUrl: string): Promise<string | null> {
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = logoUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIDE;
    canvas.height = SAMPLE_SIDE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, SAMPLE_SIDE, SAMPLE_SIDE);
    return dominantColor(context.getImageData(0, 0, SAMPLE_SIDE, SAMPLE_SIDE).data);
  } catch {
    return null;
  }
}
