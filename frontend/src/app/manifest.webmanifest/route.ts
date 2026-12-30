import type { NextRequest } from 'next/server';
import { buildManifest, readManifestQuery } from '@/lib/pwa/app-manifest';

/** The installed app's name, icon and colour: the academy's when its page asks for it, otherwise the platform's. */
export function GET(request: NextRequest): Response {
  return new Response(
    JSON.stringify(buildManifest(readManifestQuery(request.nextUrl.searchParams))),
    {
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}
