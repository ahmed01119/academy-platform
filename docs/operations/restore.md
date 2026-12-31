# Restore procedure

## Daily backups of the hosted database (2026-12-31)

A private repository, `sportexus-backups`, dumps the hosted database every night, encrypts it and proves that it restores.
Its README has the setup (two secrets) and the restore steps. Nothing of it is kept in this repository, which is public.
When the database moves to another host, change its `BACKUP_DATABASE_URL` secret.

## Self-hosted compose project

Restore **only** onto a separate database or a dedicated recovery compose project. Never `prisma migrate reset` against production.

1. Provision an empty Postgres instance (new volume).
2. Restore:

```bash
gunzip -c backups/academy-YYYYMMDDTHHMMSSZ.sql.gz | \
  docker compose -f docker-compose.prod.yml --env-file .env.production \
  exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
```

3. Run `prisma migrate status` (not reset).
4. Point a staging API at the restored database and verify login + one tenant.
5. Only then consider swapping production volumes.

Rollback of application images is independent: redeploy the previous image tag. Schema rollback requires a forward-fix migration or a restore.
