import { ACADEMY_LOGO_MAX_BYTES, ACADEMY_LOGO_TYPES } from '@academy/shared';

export type LogoProblem = 'type' | 'size' | 'unreadable';

export class LogoError extends Error {
  constructor(readonly problem: LogoProblem) {
    super(problem);
  }
}

/** Largest picture accepted from the device; it is shrunk before it is sent. */
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
/** Longest side of the stored logo, tried in order until the file is small enough. */
const TARGET_SIDES = [512, 384, 256, 192];

/** Bytes of a base64 data URL. */
export function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((base64.length * 3) / 4) - (base64.match(/=+$/)?.[0].length ?? 0);
}

export function checkLogoFile(file: Pick<File, 'type' | 'size'>): void {
  if (!(ACADEMY_LOGO_TYPES as readonly string[]).includes(file.type)) throw new LogoError('type');
  if (file.size > MAX_SOURCE_BYTES) throw new LogoError('size');
}

/** Whether no pixel (RGBA bytes) lets the background through. */
export function isOpaque(pixels: ArrayLike<number>): boolean {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! < 255) return false;
  return true;
}

/** Shrinks the chosen picture in the browser (shape and transparency kept) and returns it as a data URL to send. */
export async function prepareLogo(file: File): Promise<string> {
  checkLogoFile(file);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new LogoError('unreadable');
  });
  try {
    for (const side of TARGET_SIDES) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new LogoError('unreadable');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // Never WebP: Outlook on Windows does not show it in the academy's e-mails.
      const png = canvas.toDataURL('image/png');
      if (dataUrlBytes(png) <= ACADEMY_LOGO_MAX_BYTES) return png;
      // A photo is much smaller as a JPEG, which has no transparency.
      if (isOpaque(context.getImageData(0, 0, canvas.width, canvas.height).data)) {
        const jpeg = canvas.toDataURL('image/jpeg', 0.9);
        if (dataUrlBytes(jpeg) <= ACADEMY_LOGO_MAX_BYTES) return jpeg;
      }
    }
  } finally {
    bitmap.close();
  }
  throw new LogoError('size');
}

export function logoErrorMessage(error: unknown, isAr: boolean): string {
  const problem = error instanceof LogoError ? error.problem : null;
  if (problem === 'type') {
    return isAr ? 'اختار صورة PNG أو JPG أو WebP' : 'Choose a PNG, JPG or WebP image';
  }
  if (problem === 'size') {
    return isAr
      ? 'الصورة كبيرة جدًا، اختار صورة أصغر'
      : 'This image is too large, choose a smaller one';
  }
  if (problem === 'unreadable') {
    return isAr
      ? 'مقدرناش نفتح الصورة دي، جرّب صورة تانية'
      : 'This image could not be opened, try another';
  }
  return isAr ? 'اللوجو ماتحفظش، جرّب تاني' : 'The logo was not saved, try again';
}
