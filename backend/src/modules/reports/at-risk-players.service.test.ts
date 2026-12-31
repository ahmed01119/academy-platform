import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@academy/shared';
import type { PrismaService } from '../database/prisma.service';
import { AtRiskPlayersService } from './at-risk-players.service';

const owner: TenantContext = {
  tenantId: '00000000-0000-4000-8000-000000000301',
  actorUserId: '00000000-0000-4000-8000-000000000341',
  role: 'OWNER',
  locale: 'ar',
};
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const player = (id: string, over: object = {}) => ({
  id,
  firstName: id,
  lastName: 'X',
  emergencyContactName: 'Emergency',
  emergencyContactPhone: '0100',
  guardians: [{ firstName: 'Dad', lastName: id, phone: '0111' }],
  enrollments: [{ branch: { name: 'Nasr City' } }],
  ...over,
});

describe('AtRiskPlayersService', () => {
  let tx: Record<string, any>;
  let service: AtRiskPlayersService;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00Z'));
    tx = {
      tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo' }) },
      $queryRaw: vi.fn().mockResolvedValue([
        { player_id: 'absent', absences: 5, last_trained_on: day('2026-12-01') },
        { player_id: 'both', absences: 3, last_trained_on: null },
      ]),
      playerSubscription: {
        groupBy: vi.fn().mockResolvedValue([
          {
            playerId: 'both',
            _sum: { outstandingBalance: 600 },
            _min: { startDate: day('2026-12-16') },
          },
          {
            playerId: 'recent',
            _sum: { outstandingBalance: 300 },
            _min: { startDate: day('2026-12-17') },
          },
        ]),
      },
      player: {
        findMany: vi.fn(({ where }) =>
          Promise.resolve(
            where.id.in.map((id: string) => player(id, id === 'absent' ? { guardians: [] } : {})),
          ),
        ),
      },
    };
    service = new AtRiskPlayersService({
      withTenantTransaction: vi.fn((_ctx, fn) => fn(tx)),
    } as unknown as PrismaService);
  });
  afterEach(() => vi.useRealTimers());

  it('lists absences in a row and debts of 15 days, both reasons first, with whom to call', async () => {
    const { players } = await service.list(owner, {});
    expect(players.map((p) => p.playerId)).toEqual(['both', 'absent']);
    expect(players[0]).toMatchObject({
      absencesInRow: 3,
      lastTrainedOn: null,
      unpaid: { amount: 600, since: '2026-12-16', days: 15 },
      contactPhone: '0111',
    });
    expect(players[1]).toMatchObject({
      lastTrainedOn: '2026-12-01',
      unpaid: null,
      contactName: 'Emergency',
      contactPhone: '0100',
    });
  });

  it('never reads the money for platform staff', async () => {
    const { players } = await service.list({ ...owner, platformView: true }, {});
    expect(tx.playerSubscription.groupBy).not.toHaveBeenCalled();
    expect(players.every((p) => p.unpaid === null)).toBe(true);
  });

  it('keeps a viewer with a branch to it, whatever branch he asks for', async () => {
    await service.list({ ...owner, branchId: 'mine' }, { branchId: 'other' });
    expect(tx.player.findMany.mock.calls[0][0].where.enrollments.some).toEqual({
      status: 'ACTIVE',
      branchId: 'mine',
    });
  });
});
