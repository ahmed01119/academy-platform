import { describe, expect, it, vi } from 'vitest';
import { PortalService } from './portal.service';
import type { PrismaService } from '../database/prisma.service';

const TENANT = '00000000-0000-4000-8000-000000000201';
const PLAYER = '00000000-0000-4000-8000-000000000401';
const G1 = '00000000-0000-4000-8000-000000000501';
const G2 = '00000000-0000-4000-8000-000000000502';

function serviceWith(tx: Record<string, unknown>) {
  const prisma = {
    withPortalUserTransaction: vi.fn(async (_o: unknown, fn: (t: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;
  return new PortalService(prisma, {} as never, {} as never, {} as never);
}

const common = {
  attendanceRecord: {
    // 3 of 4 marked records attended; the unmarked one does not count. Another player's rows are ignored.
    groupBy: vi.fn().mockImplementation(async () => [
      { playerId: PLAYER, status: 'PRESENT', _count: { _all: 2 } },
      { playerId: PLAYER, status: 'LATE', _count: { _all: 1 } },
      { playerId: PLAYER, status: 'ABSENT', _count: { _all: 1 } },
      { playerId: PLAYER, status: 'UNMARKED', _count: { _all: 5 } },
      { playerId: 'someone-else', status: 'ABSENT', _count: { _all: 9 } },
    ]),
  },
  playerEvaluation: { findMany: vi.fn().mockResolvedValue([]) },
  trainingSchedule: { findMany: vi.fn().mockResolvedValue([]) },
  scheduleException: { findMany: vi.fn().mockResolvedValue([]) },
  attendanceSession: { findMany: vi.fn().mockResolvedValue([]) },
};

const player = (groupMemberships: unknown[]) => ({
  id: PLAYER,
  tenant: {
    id: TENANT,
    name: 'Stars',
    slug: 'stars',
    logoUrl: '/v1/academy-logos/l1',
    brandColor: '#c8102e',
  },
  firstName: 'Youssef',
  lastName: 'Ahmed',
  gender: 'MALE',
  dateOfBirth: new Date('2014-01-01T00:00:00Z'),
  photoUrl: null,
  status: 'ACTIVE',
  groupMemberships,
  enrollments: [{ branch: { name: 'Tagamoa' } }],
});

describe('portal profile shows academy, branch, groups and coaches (owner decision 2026-11-28)', () => {
  it('lists every group with its branch and head coach', async () => {
    const tx = {
      ...common,
      player: {
        findFirst: vi.fn().mockResolvedValue(
          player([
            {
              groupId: G1,
              group: {
                name: 'U12',
                branch: { name: 'Main' },
                coaches: [{ coachUser: { name: 'Coach Omar' } }],
              },
            },
            { groupId: G2, group: { name: 'Goalkeepers', branch: { name: 'Main' }, coaches: [] } },
          ]),
        ),
      },
    };
    const { profile, attendanceSummary } = await serviceWith(tx).getPlayerPortalData('user-1');
    expect(attendanceSummary).toMatchObject({
      totalEligible: 4,
      present: 2,
      late: 1,
      absent: 1,
    });
    expect(profile).toMatchObject({
      tenantName: 'Stars',
      tenantLogoUrl: '/v1/academy-logos/l1',
      tenantBrandColor: '#c8102e',
      branchName: 'Main',
      groupName: 'U12',
    });
    expect(profile.groups).toEqual([
      { id: G1, name: 'U12', branchName: 'Main', headCoachName: 'Coach Omar' },
      { id: G2, name: 'Goalkeepers', branchName: 'Main', headCoachName: undefined },
    ]);
  });

  it('shows the enrollment branch when the player is in no group yet', async () => {
    const tx = { ...common, player: { findFirst: vi.fn().mockResolvedValue(player([])) } };
    const { profile } = await serviceWith(tx).getPlayerPortalData('user-1');
    expect(profile.branchName).toBe('Tagamoa');
    expect(profile.groupName).toBeUndefined();
    expect(profile.groups).toEqual([]);
  });
});
