import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@academy/shared';
import { PlayerAccountsService } from './player-accounts.service';

const PLAYER = '00000000-0000-4000-8000-0000000000bb';
const GUARDIAN = '00000000-0000-4000-8000-0000000000cc';
const ctx: TenantContext = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  actorUserId: '00000000-0000-4000-8000-000000000099',
  role: 'OWNER',
  locale: 'ar',
  permissions: [],
};
const DTO = { email: 'parent@example.test', password: 'Str0ng-Pass!' };

describe('PlayerAccountsService', () => {
  const tx = {
    player: { findUnique: vi.fn(), findMany: vi.fn() },
    guardian: { update: vi.fn() },
    tenant: { findUnique: vi.fn().mockResolvedValue({ name: 'Academy' }) },
    tenantMembership: { findUnique: vi.fn() },
    playerRegistrationRequest: { findFirst: vi.fn() },
    $queryRaw: vi.fn(),
  };
  const email = { sendAccountCreated: vi.fn() };
  const audit = { logEvent: vi.fn() };
  const service = new PlayerAccountsService(
    { withTenantTransaction: (_c: unknown, fn: (t: unknown) => unknown) => fn(tx) } as never,
    audit as never,
    { hash: vi.fn().mockResolvedValue('hash') } as never,
    email as never,
  );
  const player = (over: object = {}) => ({
    firstName: 'Adam',
    lastName: 'Ali',
    guardians: [{ id: GUARDIAN, firstName: 'Ali', lastName: '-', phone: '0101', email: null }],
    enrollments: [{ branchId: 'b1' }],
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    tx.player.findUnique.mockResolvedValue(player());
    tx.$queryRaw.mockResolvedValue([{ id: 'user-1' }]);
    tx.tenant.findUnique.mockResolvedValue({ name: 'Academy' });
    email.sendAccountCreated.mockResolvedValue({ status: 'SENT' });
  });

  it('gives the player an account on their own record and e-mails it', async () => {
    const result = await service.createAccount(ctx, PLAYER, DTO);
    const values = tx.$queryRaw.mock.calls[0]!.slice(1);
    expect(values).toEqual([DTO.email, 'Adam Ali', null, 'hash', PLAYER, null]);
    expect(email.sendAccountCreated).toHaveBeenCalledWith(
      expect.objectContaining({ to: DTO.email, role: 'PLAYER', academyName: 'Academy' }),
    );
    expect(result).toMatchObject({ userId: 'user-1', emailDelivered: true });
    expect(JSON.stringify(audit.logEvent.mock.calls)).not.toContain(DTO.password);
  });

  it('gives the guardian an account on theirs, and keeps the e-mail as their contact', async () => {
    await service.createAccount(ctx, PLAYER, { ...DTO, guardianId: GUARDIAN });
    const values = tx.$queryRaw.mock.calls[0]!.slice(1);
    expect(values).toEqual([DTO.email, 'Ali', '0101', 'hash', null, GUARDIAN]);
    expect(tx.guardian.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { email: DTO.email } }),
    );
  });

  it('says so when the e-mail did not go out; the account stays', async () => {
    email.sendAccountCreated.mockRejectedValue(new Error('no mail'));
    expect(await service.createAccount(ctx, PLAYER, DTO)).toMatchObject({
      emailDelivered: false,
      deliveryStatus: 'FAILED',
    });
  });

  it('refuses another branch, a guardian of someone else, and an address in use', async () => {
    await expect(
      service.createAccount({ ...ctx, branchId: 'b2' }, PLAYER, DTO),
    ).rejects.toMatchObject({ status: 403 });
    tx.player.findUnique.mockResolvedValue(player({ guardians: [] }));
    await expect(
      service.createAccount(ctx, PLAYER, { ...DTO, guardianId: GUARDIAN }),
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    tx.$queryRaw.mockRejectedValue(new Error('duplicate key: users_email_key'));
    await expect(service.createAccount(ctx, PLAYER, DTO)).rejects.toMatchObject({ status: 409 });
    expect(email.sendAccountCreated).not.toHaveBeenCalled();
  });

  it('suggests registered players, likeliest first, and nothing to a coach without delegation', async () => {
    tx.playerRegistrationRequest.findFirst.mockResolvedValue({
      playerName: 'آدم علي',
      contactPhone: '01012345678',
      nationalId: null,
      requesterType: 'PLAYER',
      applicantUserId: 'applicant',
    });
    const row = (id: string, firstName: string, phone: string) => ({
      id,
      firstName,
      lastName: 'علي',
      dateOfBirth: new Date('2014-01-01'),
      nationalId: null,
      status: 'ACTIVE',
      emergencyContactPhone: phone,
      guardians: [],
      enrollments: [],
    });
    tx.player.findMany.mockResolvedValue([
      row('brother', 'عمر', '01012345678'),
      row('same', 'ادم', '01012345678'),
      row('other', 'كريم', '01111111111'),
    ]);
    const found = await service.findRequestMatches(ctx, 'r');
    expect(found.map((m) => [m.playerId, m.reasons])).toEqual([
      ['same', ['NAME', 'PHONE']],
      ['brother', ['PHONE']],
    ]);
    // A player who has an account cannot be given another one.
    expect(tx.player.findMany.mock.calls[0]![0].where).toMatchObject({ userId: null });

    tx.tenantMembership.findUnique.mockResolvedValue({ canReviewApplications: false });
    await expect(service.findRequestMatches({ ...ctx, role: 'COACH' }, 'r')).rejects.toMatchObject({
      status: 403,
    });
  });
});
