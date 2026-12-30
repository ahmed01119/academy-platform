/**
 * Connections one API instance opens to PostgreSQL. Prisma's own default is (CPUs x 2 + 1) of the HOST machine: on a
 * large shared host one instance could take most of the server's connections (usually 100) and a second instance, or a
 * deploy's overlap, would then be refused. A fixed number makes "instances x pool" a sum that can be planned.
 */
export const DEFAULT_DATABASE_POOL_SIZE = 25;

/** The connection string with an explicit pool size. One already written in the string (`connection_limit`) wins. */
export function databaseUrlWithPool(
  url: string | undefined,
  poolSize?: string | number,
): string | undefined {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url; // Prisma reports an invalid address better than we can.
  }
  if (parsed.searchParams.has('connection_limit')) return url;
  const size = Number(poolSize);
  const limit = Number.isInteger(size) && size > 0 ? size : DEFAULT_DATABASE_POOL_SIZE;
  return `${url}${url.includes('?') ? '&' : '?'}connection_limit=${limit}`;
}
