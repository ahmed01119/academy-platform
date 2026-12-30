/**
 * Resolves the backend base URL at RUNTIME.
 * In production, it strictly requires INTERNAL_API_URL (or NEXT_PUBLIC_API_BASE_URL).
 * It will NEVER fall back to localhost in production.
 */
export function resolveBackendBaseUrl(): string {
  const configured = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;

  if (configured && configured.trim()) {
    return configured.trim().replace(/\/v1\/?$/, '');
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'CRITICAL CONFIGURATION ERROR: INTERNAL_API_URL is required in production mode. Refusing to proxy to localhost.',
    );
  }

  // Development only fallback
  return 'http://127.0.0.1:3001';
}
