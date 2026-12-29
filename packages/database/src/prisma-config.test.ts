import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const OWNER_URL = 'postgresql://owner:x@admin-host:5432/db';
const RUNTIME_URL = 'postgresql://runtime:x@runtime-host:5432/db';

// A variable, because tsconfig's rootDir (src) does not cover the CLI configuration file.
const CONFIG_FILE = '../prisma.config.ts';

async function loadConfig(env: { admin: string; runtime: string }) {
  // An empty value counts as "not set" and, unlike a missing one, is not filled in from a developer's .env file.
  vi.stubEnv('DATABASE_ADMIN_URL', env.admin);
  vi.stubEnv('DATABASE_URL', env.runtime);
  return ((await import(CONFIG_FILE)) as { default: Record<string, unknown> }).default;
}

describe('prisma.config', { timeout: 20_000 }, () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it('runs the CLI on the owner connection when DATABASE_ADMIN_URL is set', async () => {
    const config = await loadConfig({ admin: OWNER_URL, runtime: RUNTIME_URL });
    // Prisma 6 ignores `datasource` unless the engine is 'classic'.
    expect(config).toMatchObject({ engine: 'classic', datasource: { url: OWNER_URL } });
  });

  it('falls back to DATABASE_URL', async () => {
    const config = await loadConfig({ admin: '', runtime: RUNTIME_URL });
    expect(config).toMatchObject({ engine: 'classic', datasource: { url: RUNTIME_URL } });
  });

  it('loads without any database URL, so `prisma generate` works before a database exists', async () => {
    const config = await loadConfig({ admin: '', runtime: '' });
    expect(config).not.toHaveProperty('datasource');
  });
});
