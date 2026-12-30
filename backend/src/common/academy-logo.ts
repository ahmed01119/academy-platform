import { BadRequestException } from '@nestjs/common';
import { ACADEMY_LOGO_MAX_BYTES, ErrorCode, type AcademyLogoType } from '@academy/shared';

export interface AcademyLogoImage {
  contentType: AcademyLogoType;
  data: Buffer<ArrayBuffer>;
}

/** Where a stored logo is served; the web app proxies /v1 to the API, so the same path works in the browser. */
export function academyLogoPath(id: string): string {
  return `/v1/academy-logos/${id}`;
}

/** The image type from its first bytes: what the sender claims is not trusted. */
function sniffImageType(data: Buffer): AcademyLogoType | null {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Decodes an uploaded logo (already checked by AcademyLogoDataUrlSchema) and makes sure it really is an image. */
export function decodeAcademyLogo(dataUrl: string): AcademyLogoImage {
  const data = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const contentType = sniffImageType(data);
  if (!contentType || data.length > ACADEMY_LOGO_MAX_BYTES) {
    throw new BadRequestException({
      code: ErrorCode.VALIDATION_FAILED,
      message: 'The logo must be a PNG, JPEG or WebP image of at most 300 KB',
    });
  }
  return { contentType, data };
}
