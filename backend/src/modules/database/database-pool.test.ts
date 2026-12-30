import { describe, expect, it } from 'vitest';
import { databaseUrlWithPool, DEFAULT_DATABASE_POOL_SIZE } from './database-pool';

describe('database pool size', () => {
  const url = 'postgresql://app:p%40ss@db.example.test:5432/academy';

  it('is always explicit, never the number of the host CPUs', () => {
    expect(databaseUrlWithPool(url)).toBe(`${url}?connection_limit=${DEFAULT_DATABASE_POOL_SIZE}`);
    expect(databaseUrlWithPool(url, '')).toContain(`=${DEFAULT_DATABASE_POOL_SIZE}`);
    expect(databaseUrlWithPool(url, 'many')).toContain(`=${DEFAULT_DATABASE_POOL_SIZE}`);
  });

  it('can be set, and keeps the other parameters', () => {
    expect(databaseUrlWithPool(`${url}?sslmode=require`, '40')).toBe(
      `${url}?sslmode=require&connection_limit=40`,
    );
  });

  it('leaves a size already written in the connection string', () => {
    expect(databaseUrlWithPool(`${url}?connection_limit=5`, '40')).toBe(
      `${url}?connection_limit=5`,
    );
  });

  it('leaves a missing or invalid address to Prisma', () => {
    expect(databaseUrlWithPool(undefined)).toBeUndefined();
    expect(databaseUrlWithPool('not a url')).toBe('not a url');
  });
});
