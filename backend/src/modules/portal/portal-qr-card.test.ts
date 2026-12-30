import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { PortalService } from './portal.service';

const TENANT = '00000000-0000-4000-8000-000000000201';
const PLAYER = '00000000-0000-4000-8000-000000000401';

const player = (card: Record<string, unknown> = {}) => ({
  id: PLAYER,
  tenant: { id: TENANT, name: 'Stars', slug: 'stars', logoUrl: null, brandColor: null },
  firstName: 'Youssef',
  lastName: 'Ahmed',
  photoUrl: null,
  membershipNumber: null,
  qrCardCode: null,
  qrCardIssuedAt: null,
  qrCardRevokedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...card,
});

function setup(...reads: unknown[]) {
  const findFirst = vi.fn();
  for (const read of reads) findFirst.mockResolvedValueOnce(read);
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const withTenantTransaction = vi.fn(async (_o: unknown, fn: (t: unknown) => unknown) =>
    fn({ player: { updateMany } }),
  );
  const logEvent = vi.fn().mockResolvedValue(undefined);
  const prisma = {
    // The portal context only reads: an update on it is what used to fail.
    withPortalUserTransaction: vi.fn(async (_o: unknown, fn: (t: unknown) => unknown) =>
      fn({ player: { findFirst } }),
    ),
    withTenantTransaction,
  } as unknown as PrismaService;
  const service = new PortalService(prisma, {} as never, {} as never, {} as never, undefined, {
    logEvent,
  } as never);
  return { service, updateMany, withTenantTransaction, logEvent };
}

describe("a player's own QR card", () => {
  it('is issued on the first visit, in the academy context and only on their own record', async () => {
    const issued = player({ qrCardCode: 'c0de', membershipNumber: 'STAR-2026-1' });
    const { service, updateMany, withTenantTransaction, logEvent } = setup(player(), issued);
    await expect(service.getMyPlayerQrCard('user-1')).resolves.toMatchObject({
      qrCardCode: 'c0de',
      membershipNumber: 'STAR-2026-1',
      isRevoked: false,
    });
    expect(withTenantTransaction.mock.calls[0]?.[0]).toEqual({
      tenantId: TENANT,
      actorUserId: 'user-1',
    });
    expect(updateMany.mock.calls[0]?.[0].where).toEqual({
      id: PLAYER,
      tenantId: TENANT,
      userId: 'user-1',
      qrCardCode: null,
    });
    expect(logEvent).toHaveBeenCalledTimes(1);
  });

  it('is never replaced once issued, even when revoked', async () => {
    const revokedAt = new Date('2026-02-01T00:00:00Z');
    const { service, updateMany } = setup(
      player({ qrCardCode: 'c0de', qrCardRevokedAt: revokedAt }),
    );
    await expect(service.getMyPlayerQrCard('user-1')).resolves.toMatchObject({ isRevoked: true });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('answers 404 for an account without a player profile', async () => {
    const { service, withTenantTransaction } = setup(null);
    await expect(service.getMyPlayerQrCard('user-1')).rejects.toMatchObject({ status: 404 });
    expect(withTenantTransaction).not.toHaveBeenCalled();
  });
});
