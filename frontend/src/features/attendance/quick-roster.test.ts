import { describe, expect, it } from 'vitest';
import type { QuickRosterGroup, QuickRosterPlayer, QuickRosterResponse } from '@academy/shared';
import {
  asNewSession,
  autoGroupFor,
  buildFinishPlan,
  groupForPlayer,
  groupOptionsFor,
  matchesSearch,
  mergeDraft,
  newSessionDraft,
  parseAmount,
  paymentProblem,
  pendingPayments,
  previewFinish,
  defaultFee,
  EXEMPT,
  readFee,
  saveAttempt,
} from './quick-roster';

const G1 = '00000000-0000-4000-8000-000000000001'; // trains today
const G2 = '00000000-0000-4000-8000-000000000002'; // trains today
const G3 = '00000000-0000-4000-8000-000000000003'; // not today
const G4 = '00000000-0000-4000-8000-000000000004'; // another branch
const B1 = '00000000-0000-4000-8000-0000000000b1';
const S1 = '00000000-0000-4000-8000-0000000000e1';
const B2 = '00000000-0000-4000-8000-0000000000b2';

const groups: QuickRosterGroup[] = [
  {
    id: G1,
    name: 'U10',
    branchId: B1,
    trainsToday: true,
    todayTimes: ['17:00-18:30'],
    closedToday: false,
    closedSessionId: null,
  },
  {
    id: G2,
    name: 'U12',
    branchId: B1,
    trainsToday: true,
    todayTimes: ['18:30-20:00'],
    closedToday: false,
    closedSessionId: null,
  },
  {
    id: G3,
    name: 'U14',
    branchId: B1,
    trainsToday: false,
    todayTimes: [],
    closedToday: false,
    closedSessionId: null,
  },
  {
    id: G4,
    name: 'Zayed U12',
    branchId: B2,
    trainsToday: true,
    todayTimes: ['17:00-18:30'],
    closedToday: false,
    closedSessionId: null,
  },
];

const player = (
  id: string,
  groupIds: string[],
  today: QuickRosterPlayer['today'] = null,
  branchIds: string[] = [B1],
) => ({
  id,
  name: `Player ${id}`,
  photoUrl: null,
  branchIds,
  groupIds,
  today,
});

/** Owner decision 2026-12-28. */
describe('branch-wide quick attendance rules', () => {
  it('puts a player in the one of his groups that trains today, or his only group; otherwise the coach picks', () => {
    expect(autoGroupFor(player('a', [G1, G3]), groups)).toBe(G1);
    expect(autoGroupFor(player('b', [G3]), groups)).toBe(G3);
    expect(autoGroupFor(player('c', [G1, G2]), groups)).toBeNull(); // two groups train today
    expect(autoGroupFor(player('d', []), groups)).toBeNull(); // no group
  });

  it('builds the marks to save and lists the marked players whose group is missing', () => {
    const players = [player('a', [G1]), player('c', [G1, G2]), player('d', []), player('e', [G1])];
    const plan = buildFinishPlan(players, groups, {
      marks: { a: 'PRESENT', c: 'LATE', d: 'PRESENT' },
      groups: { d: G3 },
    });
    expect(plan.marks).toEqual([
      { playerId: 'a', groupId: G1, status: 'PRESENT' },
      { playerId: 'd', groupId: G3, status: 'PRESENT' },
    ]);
    expect(plan.needGroup).toEqual(['c']);
    expect(plan.closedGroup).toEqual([]);
  });

  it('previews per group, counting unmarked members who will be recorded absent', () => {
    const players = [player('a', [G1]), player('b', [G1]), player('c', [G1, G2])];
    const plan = buildFinishPlan(players, groups, {
      marks: { a: 'PRESENT', c: 'PRESENT' },
      groups: { c: G2 },
    });
    const preview = previewFinish(players, groups, plan);
    expect(preview).toEqual([
      // c trained with U12, so U10 does not count him absent.
      {
        groupId: G1,
        groupName: 'U10',
        present: 1,
        late: 0,
        absent: 0,
        excused: 0,
        unmarkedMembers: 1,
      },
      {
        groupId: G2,
        groupName: 'U12',
        present: 1,
        late: 0,
        absent: 0,
        excused: 0,
        unmarkedMembers: 0,
      },
    ]);
  });

  it("resumes from today's records, with the device's unsaved marks on top", () => {
    const players = [
      player('a', [G1], { groupId: G1, sessionId: S1, status: 'LATE', locked: false }),
      player('b', [G1]),
    ];
    expect(mergeDraft(players, { marks: { b: 'PRESENT', gone: 'PRESENT' }, groups: {} })).toEqual({
      marks: { a: 'LATE', b: 'PRESENT' },
      groups: { a: G1 },
    });
  });

  it("offers only the groups of the player's branches, and ignores a choice outside them", () => {
    const local = player('x', []);
    expect(groupOptionsFor(local, groups).map((g) => g.id)).toEqual([G1, G2, G3]);
    const both = player('y', [], null, [B1, B2]);
    expect(groupOptionsFor(both, groups).map((g) => g.id)).toEqual([G1, G2, G3, G4]);
    expect(groupForPlayer(local, groups, { marks: {}, groups: { x: G4 } })).toBeNull();
    expect(groupForPlayer(both, groups, { marks: {}, groups: { y: G4 } })).toBe(G4);
  });

  it('a closed session is final: its marks are not sent again and the device copy cannot change them', () => {
    const locked = player('l', [G1], {
      groupId: G1,
      sessionId: S1,
      status: 'ABSENT',
      locked: true,
    });
    const draft = mergeDraft([locked], { marks: { l: 'PRESENT' }, groups: {} });
    expect(draft.marks.l).toBe('ABSENT');
    expect(buildFinishPlan([locked], groups, draft).marks).toEqual([]);
  });

  it('a new mark for a group whose session of today is closed needs a change request', () => {
    const closed = groups.map((g) => (g.id === G1 ? { ...g, closedToday: true } : g));
    const plan = buildFinishPlan([player('n', [G1])], closed, {
      marks: { n: 'PRESENT' },
      groups: {},
    });
    expect(plan.marks).toEqual([]);
    expect(plan.closedGroup).toEqual(['n']);
  });

  it('finds names regardless of Arabic letter forms and case', () => {
    expect(matchesSearch('أحمد علي', 'احمد')).toBe(true);
    expect(matchesSearch('مريم', 'مريم')).toBe(true);
    expect(matchesSearch('Omar Khaled', 'omar')).toBe(true);
    expect(matchesSearch('Omar Khaled', 'zz')).toBe(false);
  });
});

describe('saveAttempt', () => {
  it('keeps the key while the same save is retried and changes it otherwise', () => {
    let n = 0;
    const newKey = () => `k${++n}`;
    const first = saveAttempt(null, '150|CASH|b1', newKey);
    expect(saveAttempt(first, '150|CASH|b1', newKey).key).toBe('k1');
    expect(saveAttempt(first, '200|CASH|b1', newKey).key).toBe('k2');
  });
});

describe('parseAmount', () => {
  it('reads Arabic and English digits and refuses anything that is not a positive amount', () => {
    expect(parseAmount('250')).toBe(250);
    expect(parseAmount('٢٥٠٫٥')).toBe(250.5);
    expect(parseAmount(' 1,250.75 ')).toBe(1250.75);
    for (const bad of ['', '0', '-5', 'abc', '1.234', '99999999']) {
      expect(parseAmount(bad)).toBeNull();
    }
  });
});

/** Owner request 2026-12-30. */
describe('another session on the same day', () => {
  const locked = { groupId: G1, sessionId: S1, status: 'PRESENT' as const, locked: true };
  const roster: QuickRosterResponse = {
    date: '2026-12-30',
    canCorrectDirectly: true,
    canRecordPayments: true,
    branches: [],
    groups: groups.map((g) => (g.id === G1 ? { ...g, closedToday: true, closedSessionId: S1 } : g)),
    players: [player('a', [G1], locked), player('b', [G2])],
  };

  it('unlocks the finished players and groups, and keeps the marks not saved yet', () => {
    const draft = newSessionDraft(roster.players, {
      marks: { a: 'PRESENT', b: 'LATE' },
      groups: { a: G1 },
    });
    expect(draft).toEqual({ marks: { b: 'LATE' }, groups: {}, newSession: true });

    const marks = { ...draft.marks, a: 'PRESENT' as const };
    const view = asNewSession(roster);
    expect(buildFinishPlan(view.players, view.groups, { ...draft, marks })).toEqual({
      marks: [
        { playerId: 'a', groupId: G1, status: 'PRESENT' },
        { playerId: 'b', groupId: G2, status: 'LATE' },
      ],
      needGroup: [],
      closedGroup: [],
    });
    // Outside a new session the finished one stays final.
    expect(
      buildFinishPlan(roster.players, roster.groups, { marks, groups: {} }).marks,
    ).toHaveLength(1);
  });

  it('is still being taken after a reload, and not after it is finished', () => {
    const saved = { marks: { a: 'LATE' as const }, groups: {}, newSession: true };
    expect(mergeDraft(asNewSession(roster).players, saved)).toEqual(saved);
    expect(mergeDraft(roster.players, null).newSession).toBeUndefined();
  });
});

describe('pendingPayments', () => {
  it('lists the typed amounts finishing records, and the ones that cannot be recorded', () => {
    expect(
      pendingPayments(
        {
          a: { text: '٢٥٠', method: 'CASH' },
          b: { text: ' ', method: 'CASH' },
          c: { text: 'x', method: 'CARD' },
          d: { text: '251', method: 'CASH' },
        },
        () => 250,
      ),
    ).toEqual({ ready: [{ playerId: 'a', amount: 250, method: 'CASH' }], invalid: ['c', 'd'] });
    expect(paymentProblem('1', 0)).toBe('TOO_MUCH');
  });
});

describe('readFee', () => {
  it('takes a plan or a monthly amount', () => {
    expect(readFee({ planId: 'p', text: '5' })).toEqual({ planId: 'p' });
    expect(readFee({ planId: '', text: '٦٠٠' })).toEqual({ feeAmount: 600 });
    expect(readFee({ planId: '', text: '' })).toBeNull();
  });

  it('starts on the unified subscription when the academy has one (2026-12-30)', () => {
    expect(readFee(defaultFee(400))).toEqual({ unified: true });
    expect(readFee(defaultFee(null))).toBeNull();
    expect(readFee({ planId: EXEMPT, text: '5' })).toEqual({ exempt: true });
  });
});
