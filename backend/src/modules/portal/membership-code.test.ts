import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatePlayerJoinRequestSchema } from '@academy/shared';
import { linkByMembershipCode } from './membership-code';

const dto = (extra: object = {}) => ({
  ...CreatePlayerJoinRequestSchema.parse({
    tenantId: '00000000-0000-4000-8000-000000000001',
    playerName: 'ادم على',
    contactEmail: 'a@example.test',
    contactPhone: '+20 101 234 5678',
    ...extra,
  }),
  membershipCode: 'MEM-1A2B3C4D',
});

describe('linkByMembershipCode', () => {
  const tx = { $queryRaw: vi.fn() };
  const link = (extra?: object) => linkByMembershipCode(tx as never, dto(extra));
  const found = (over: object = {}) =>
    tx.$queryRaw.mockResolvedValueOnce([
      { first_name: 'آدم', last_name: 'علي', has_account: false, ...over },
    ]);

  beforeEach(() => tx.$queryRaw.mockReset());

  it('links when the code and the name match, and sends the last digits of the phone', async () => {
    found();
    tx.$queryRaw.mockResolvedValueOnce([{ player_id: 'p1', tenant_name: 'Academy' }]);
    expect(await link()).toEqual({ playerId: 'p1', tenantName: 'Academy' });
    expect(tx.$queryRaw.mock.calls[1]!.at(-1)).toBe('1012345678');
  });

  it('accepts a player registered with one name', async () => {
    found({ last_name: '-' });
    tx.$queryRaw.mockResolvedValueOnce([{ player_id: 'p1', tenant_name: 'Academy' }]);
    expect(await link({ playerName: 'آدم' })).not.toBeNull();
  });

  it('leaves it to the academy when the phone is another one', async () => {
    found();
    tx.$queryRaw.mockResolvedValueOnce([]);
    expect(await link()).toBeNull();
  });

  it('answers a wrong code and a wrong name the same way', async () => {
    tx.$queryRaw.mockResolvedValueOnce([]);
    const wrongCode = await link().catch((e: { response: unknown }) => e.response);
    found({ first_name: 'عمر' });
    const wrongName = await link().catch((e: { response: unknown }) => e.response);
    expect(wrongCode).toEqual(wrongName);
    expect(wrongCode).toMatchObject({ code: 'MEMBERSHIP_CODE_INVALID' });
  });

  it('refuses a second player account, but lets a guardian follow that player', async () => {
    found({ has_account: true });
    await expect(link()).rejects.toMatchObject({ status: 409 });
    found({ has_account: true });
    tx.$queryRaw.mockResolvedValueOnce([{ player_id: 'p1', tenant_name: 'Academy' }]);
    expect(await link({ requesterType: 'GUARDIAN', guardianName: 'علي حسن' })).not.toBeNull();
  });
});
