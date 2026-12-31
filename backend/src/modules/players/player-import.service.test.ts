import { describe, expect, it, vi } from 'vitest';
import type { ImportPlayersRequest, TenantContext } from '@academy/shared';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../database/prisma.service';
import { PlayerImportService } from './player-import.service';

const BRANCH = '00000000-0000-4000-8000-0000000000b1';
const GROUP = '00000000-0000-4000-8000-0000000000c1';
const CONTEXT: TenantContext = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  actorUserId: '00000000-0000-4000-8000-000000000099',
  locale: 'ar',
};

const row = (n: number, over: Partial<ImportPlayersRequest['players'][number]> = {}) => ({
  row: n,
  firstName: 'لاعب',
  lastName: `رقم ${n}`,
  gender: 'MALE' as const,
  dateOfBirth: '2015-01-01',
  guardianName: 'محمود علي',
  guardianPhone: '01012345678',
  ...over,
});
const request = (over: Partial<ImportPlayersRequest> = {}): ImportPlayersRequest => ({
  branchId: BRANCH,
  sport: 'FOOTBALL',
  dryRun: false,
  players: [row(2), row(3, { groupId: GROUP })],
  ...over,
});

function setup(over: { existing?: unknown[]; branch?: object; group?: object; max?: number } = {}) {
  const many = () => vi.fn().mockResolvedValue({ count: 0 });
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    player: {
      findMany: vi.fn().mockResolvedValue(over.existing ?? []),
      count: vi.fn().mockResolvedValue(10),
      createMany: many(),
    },
    guardian: { createMany: many() },
    playerEnrollment: { count: vi.fn().mockResolvedValue(10), createMany: many() },
    groupMember: { createMany: many() },
    branch: {
      findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE', capacity: null, ...over.branch }),
    },
    trainingGroup: {
      findMany: vi.fn().mockImplementation(({ where }) =>
        where.id.in.map((id: string) => ({
          id,
          name: 'U12',
          sport: 'SWIMMING',
          capacity: null,
          _count: { members: 5 },
          ...over.group,
        })),
      ),
    },
    tenantSubscription: {
      findUnique: vi.fn().mockResolvedValue({ plan: { maxPlayers: over.max ?? 0 } }),
    },
  };
  const audit = { logEvent: vi.fn().mockResolvedValue(undefined) };
  const prisma = {
    withTenantTransaction: (_: unknown, fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const service = new PlayerImportService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
  );
  return { service, tx, audit };
}

describe('PlayerImportService', () => {
  it('saves the player, guardian, enrollment and group, and records it once', async () => {
    const { service, tx, audit } = setup();
    expect(await service.importPlayers(CONTEXT, request())).toEqual({
      created: 2,
      duplicateRows: [],
    });
    const players = tx.player.createMany.mock.calls[0]![0].data;
    const enrollments = tx.playerEnrollment.createMany.mock.calls[0]![0].data;
    expect(tx.guardian.createMany.mock.calls[0]![0].data[0]).toMatchObject({
      playerId: players[0].id,
      firstName: 'محمود',
      lastName: 'علي',
      isPrimary: true,
    });
    // A group's player trains the group's sport.
    expect(enrollments.map((e: { sport: string }) => e.sport)).toEqual(['FOOTBALL', 'SWIMMING']);
    expect(tx.groupMember.createMany.mock.calls[0]![0].data).toMatchObject([
      { groupId: GROUP, playerId: players[1].id },
    ]);
    expect(audit.logEvent).toHaveBeenCalledTimes(1);
  });

  it('leaves out children already there or repeated in the sheet, however they were typed', async () => {
    const { service, tx } = setup({
      existing: [
        {
          firstName: 'أحمد',
          lastName: 'مصطفى',
          emergencyContactPhone: '000',
          guardians: [{ phone: '+201012345678' }],
        },
      ],
    });
    const players = [
      row(2, { firstName: 'احمد', lastName: 'مصطفي' }),
      row(3),
      row(4, { lastName: 'رقم 3' }),
    ];
    expect(await service.importPlayers(CONTEXT, request({ players }))).toEqual({
      created: 1,
      duplicateRows: [2, 4],
    });
    expect(tx.player.createMany.mock.calls[0]![0].data).toHaveLength(1);
  });

  it('only checks with dryRun', async () => {
    const { service, tx, audit } = setup();
    expect((await service.importPlayers(CONTEXT, request({ dryRun: true }))).created).toBe(2);
    expect(tx.player.createMany).not.toHaveBeenCalled();
    expect(audit.logEvent).not.toHaveBeenCalled();
  });

  it('refuses everything when the branch, a group or the plan has no room', async () => {
    for (const over of [
      { branch: { capacity: 11 } },
      { group: { capacity: 5 } },
      { max: 11 },
      { branch: { status: 'INACTIVE' } },
    ]) {
      const { service, tx } = setup(over);
      await expect(service.importPlayers(CONTEXT, request())).rejects.toThrow();
      expect(tx.player.createMany).not.toHaveBeenCalled();
    }
    // Exactly enough room is enough.
    const { service } = setup({ branch: { capacity: 12 }, group: { capacity: 6 }, max: 12 });
    expect((await service.importPlayers(CONTEXT, request())).created).toBe(2);
  });

  it('refuses a group of another branch, and another branch than the staff member has', async () => {
    const { service, tx } = setup();
    tx.trainingGroup.findMany.mockResolvedValue([]);
    await expect(service.importPlayers(CONTEXT, request())).rejects.toThrow('Training group');
    await expect(
      service.importPlayers({ ...CONTEXT, branchId: 'other' }, request()),
    ).rejects.toThrow('assigned branch');
  });
});
