import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';
import { resolveBackendBaseUrl } from '@/lib/http/backend-url';
import { isLogoId } from '@/lib/pwa/app-manifest';

const SIZES = [180, 192, 512];
/** Part of the icon the logo fills. A maskable icon is cut to a circle, so the logo stays well inside it. */
const FILL = { any: 0.86, maskable: 0.6 };
const FETCH_TIMEOUT_MS = 8000;

/**
 * An academy's logo as a square PNG app icon: phones need exact square sizes, and a logo can have any shape. White
 * behind it, as in the app. Without a usable logo the Sportexus icon is served instead.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ logoId: string }> },
): Promise<Response> {
  const { logoId } = await params;
  const query = request.nextUrl.searchParams;
  const size = SIZES.find((s) => String(s) === query.get('size')) ?? 192;
  const isMaskable = query.get('maskable') === '1';
  try {
    if (!isLogoId(logoId)) throw new Error('not a logo id');
    const logo = await fetch(`${resolveBackendBaseUrl()}/v1/academy-logos/${logoId}`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!logo.ok) throw new Error(`logo answered ${logo.status}`);
    const type = logo.headers.get('content-type') ?? 'image/png';
    const data = Buffer.from(await logo.arrayBuffer()).toString('base64');
    const side = Math.round(size * FILL[isMaskable ? 'maskable' : 'any']);
    const image = new ImageResponse(
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#ffffff',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into a PNG, not a page */}
        <img
          src={`data:${type};base64,${data}`}
          width={side}
          height={side}
          style={{ objectFit: 'contain' }}
        />
      </div>,
      { width: size, height: size },
    );
    // Drawn before answering, so a logo that cannot be drawn still gets the fallback below.
    const png = await image.arrayBuffer();
    if (png.byteLength === 0) throw new Error('empty image');
    return new Response(png, {
      headers: {
        'Content-Type': 'image/png',
        // A changed logo gets a new id, so this address never changes.
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    const fallback = isMaskable
      ? '/icon-maskable-512.png'
      : size === 180
        ? '/apple-touch-icon.png'
        : `/icon-${size}.png`;
    return new Response(null, {
      status: 307,
      headers: { Location: fallback, 'Cache-Control': 'no-store' },
    });
  }
}
