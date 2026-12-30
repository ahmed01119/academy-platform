import type { NextConfig } from 'next';
import fs from 'fs';
import path from 'path';

// Read generated buildId and commitSha from public/version.json if available
let initialBuildId = process.env.BUILD_ID || process.env.GITHUB_SHA || '';
let initialCommitSha = process.env.COMMIT_SHA || process.env.GITHUB_SHA || '';
try {
  const versionPath = path.resolve(__dirname, 'public/version.json');
  if (fs.existsSync(versionPath)) {
    const v = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
    if (v.buildId) initialBuildId = v.buildId;
    if (v.commitSha) initialCommitSha = v.commitSha;
  }
} catch {
  // Ignore file read error in edge cases
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    // Pages are client components without server data, so a page already visited (or prefetched) opens again without
    // asking the server for its shell. Next's default is to ask on every click.
    staleTimes: { dynamic: 300, static: 300 },
  },
  transpilePackages: ['@academy/shared'],
  // `next build` type-checks app code only; test files are type-checked by `pnpm typecheck`
  // (tsconfig.json includes them, tsconfig.build.json excludes them).
  typescript: { tsconfigPath: 'tsconfig.build.json' },
  output: process.env.BUILD_STANDALONE === 'true' ? 'standalone' : undefined,
  env: {
    NEXT_PUBLIC_BUILD_ID: initialBuildId,
    NEXT_PUBLIC_COMMIT_SHA: initialCommitSha,
  },
  generateBuildId: async () => initialBuildId || `build-${Date.now().toString(36)}`,
  async headers() {
    return [
      {
        source: '/version.json',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
          { key: 'Expires', value: '0' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
          { key: 'Expires', value: '0' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
  // Proxying to the backend API is handled dynamically at runtime by
  // frontend/src/app/v1/[...path]/route.ts. This ensures INTERNAL_API_URL is evaluated
  // at runtime on every request without statically baking localhost into build artifacts.
  async rewrites() {
    return [];
  },
  // No redirect for "/": the site opens on the landing page (src/app/page.tsx), which offers signed-in visitors a link
  // to their dashboard. Redirecting "/" to /dashboard sent every new visitor to the login page instead.
};

export default nextConfig;
