/*
 * Prepares a NEW, EMPTY PostgreSQL server for the platform (first use: a new Railway project, 2026-12-31):
 * the restricted runtime role, all migrations, and the platform owner's account.
 *
 *   node scripts/setup-empty-database.js
 *
 * Reads .env.railway in the project folder (git ignores it):
 *   SETUP_DATABASE_URL=...   the owner connection, reachable from this computer (Railway: DATABASE_PUBLIC_URL)
 *   OWNER_EMAIL=...          the platform owner's sign-in address
 *   OWNER_NAME=...           optional
 * Writes .env.railway.ready: the variables of both services and the owner's first password (changed at first sign-in).
 * Nothing secret is printed. Stops without changing anything when the database already has users.
 */
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { vapidKeyLines } = require('./generate-vapid-keys');

const ROOT = path.resolve(__dirname, '..');
const INPUT = path.join(ROOT, '.env.railway');
const OUTPUT = path.join(ROOT, '.env.railway.ready');
const DATABASE = path.join(ROOT, 'packages/database');
const ROLE = 'sportexus_app';

const fromDatabase = require('node:module').createRequire(path.join(DATABASE, 'package.json'));
const fromBackend = require('node:module').createRequire(path.join(ROOT, 'backend/package.json'));
const { PrismaClient } = fromDatabase('@prisma/client');
const argon2 = fromBackend('argon2');

const secret = (bytes) => crypto.randomBytes(bytes).toString('hex');

function readInput() {
  if (!fs.existsSync(INPUT)) throw new Error(`Create ${INPUT} first (see the top of this script)`);
  const values = {};
  for (const line of fs.readFileSync(INPUT, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) values[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  const email = (values.OWNER_EMAIL ?? '').toLowerCase();
  if (!/^postgres(ql)?:\/\//.test(values.SETUP_DATABASE_URL ?? '')) {
    throw new Error('SETUP_DATABASE_URL must be a postgresql:// address');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('OWNER_EMAIL is not valid');
  return { url: values.SETUP_DATABASE_URL, email, name: values.OWNER_NAME || 'Platform Owner' };
}

async function main() {
  const { url, email, name } = readInput();
  // Running it twice would replace the only copy of the first run's passwords.
  if (fs.existsSync(OUTPUT)) throw new Error(`${OUTPUT} already exists; keep it and use it`);

  const prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
  try {
    const [{ exists }] =
      await prisma.$queryRaw`SELECT to_regclass('public.users') IS NOT NULL AS exists`;
    if (exists && (await prisma.user.count()) > 0) {
      throw new Error('This database already has users. Nothing was changed.');
    }

    // The role comes first: the migrations give it its privileges.
    const rolePassword = secret(24);
    const [role] = await prisma.$queryRaw`SELECT 1 AS one FROM pg_roles WHERE rolname = ${ROLE}`;
    await prisma.$executeRawUnsafe(
      `${role ? 'ALTER' : 'CREATE'} ROLE ${ROLE} WITH LOGIN NOCREATEDB NOCREATEROLE PASSWORD '${rolePassword}'`,
    );
    await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${ROLE}`);
    await prisma.$executeRawUnsafe('REVOKE CREATE ON SCHEMA public FROM PUBLIC');

    console.log('Applying the migrations...');
    const prismaCli = path.join(DATABASE, 'node_modules/prisma/build/index.js');
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: DATABASE,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, DATABASE_URL: url, DATABASE_ADMIN_URL: url },
    });

    const password = `Sx-${crypto.randomBytes(9).toString('base64url')}7a`;
    await prisma.user.create({
      data: {
        email,
        name,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        isPlatformSuperAdmin: true,
        isPlatformOwner: true,
        isEmailVerified: true,
        mustResetPassword: true,
      },
    });

    const proxySecret = secret(32);
    // ${{Service.NAME}} is filled in by Railway; the names are those of the services in the project.
    fs.writeFileSync(
      OUTPUT,
      `# Secret. Do not send this file to anyone.

# ===== First sign-in (a new password is asked for) =====
# ${email}
# ${password}

# ===== sportexus-api -> Variables -> Raw Editor =====
RAILWAY_DOCKERFILE_PATH=Dockerfile
NODE_ENV=production
PORT=3001
DATABASE_ADMIN_URL=\${{Postgres.DATABASE_URL}}
DATABASE_URL=postgresql://${ROLE}:${rolePassword}@\${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/\${{Postgres.PGDATABASE}}?schema=public
DATABASE_POOL_SIZE=10
JWT_SECRET=${secret(32)}
INTERNAL_PROXY_SECRET=${proxySecret}
TRUST_PROXY_HOPS=1
COOKIE_SECURE=true
ALLOW_IN_MEMORY_RATE_LIMIT=true
CORS_ORIGIN=https://\${{sportexus-web.RAILWAY_PUBLIC_DOMAIN}}
NEXT_PUBLIC_APP_URL=https://\${{sportexus-web.RAILWAY_PUBLIC_DOMAIN}}
${vapidKeyLines()}
VAPID_SUBJECT=https://\${{sportexus-web.RAILWAY_PUBLIC_DOMAIN}}

# ===== sportexus-web -> Variables -> Raw Editor =====
RAILWAY_DOCKERFILE_PATH=Dockerfile.web
NODE_ENV=production
PORT=8000
WEB_WORKERS=1
WEB_TRUSTED_PROXY_HOPS=1
INTERNAL_API_URL=http://\${{sportexus-api.RAILWAY_PRIVATE_DOMAIN}}:3001
INTERNAL_PROXY_SECRET=${proxySecret}
`,
      { mode: 0o600, flag: 'wx' },
    );
    console.log(`Ready. The variables and the first password are in ${OUTPUT}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  // A connection error can carry the address: keep the password out of the terminal.
  console.error(`Failed: ${String(err.message ?? err).replace(/:\/\/[^@\s]*@/g, '://***@')}`);
  process.exit(1);
});
