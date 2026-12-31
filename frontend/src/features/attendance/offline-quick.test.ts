import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuickRosterResponse } from '@academy/shared';
import { ApiError } from '@/lib/http/api-error';

const api = vi.hoisted(() => ({ quickPayment: vi.fn(), quickFinish: vi.fn() }));
vi.mock('./api', () => ({ attendanceApi: api }));

import {
  addWaiting,
  deviceDate,
  forgetRosterCopies,
  hasRosterCopy,
  isConnectionProblem,
  loadRosterCopy,
  readWaiting,
  saveRosterCopy,
  sendWaiting,
  withWaiting,
  type WaitingSheet,
} from './offline-quick';

const owner = { tenantId: 't1', userId: 'u1' };
const sheet = (sheetId: string, over: Partial<WaitingSheet> = {}): WaitingSheet => ({
  sheetId,
  date: '2026-12-31',
  takenAt: '2026-12-31T16:00:00.000Z',
  marks: [{ playerId: 'p1', groupId: 'g1', status: 'PRESENT' }],
  payments: [{ playerId: 'p1', amount: 200, method: 'CASH', key: `pay-${sheetId}` }],
  ...over,
});
const roster = {
  date: '2026-12-31',
  groups: [
    { id: 'g1', closedToday: false, trainsToday: true, todayTimes: ['17:00-18:00'] },
    { id: 'g2', closedToday: false, trainsToday: true, todayTimes: [] },
  ],
  players: [
    { id: 'p1', today: null, money: { outstanding: 500, paidToday: 0, subscription: {} } },
    { id: 'p2', today: { locked: true }, money: null },
  ],
} as unknown as QuickRosterResponse;

/** The tests run without a browser: stored items are the object's own keys, as in `localStorage`. */
function fakeStorage(): Storage {
  const methods = {
    getItem(this: Record<string, string>, key: string) {
      return this[key] ?? null;
    },
    setItem(this: Record<string, string>, key: string, value: string) {
      this[key] = value;
    },
    removeItem(this: Record<string, string>, key: string) {
      delete this[key];
    },
  };
  return Object.create(methods) as Storage;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage());
  api.quickPayment.mockReset().mockResolvedValue({});
  api.quickFinish.mockReset().mockResolvedValue({});
});

describe('attendance waiting on the device', () => {
  it('sends the money, then the attendance, oldest first, for the academy it was taken in', async () => {
    addWaiting(owner, sheet('s1'));
    addWaiting(owner, sheet('s2', { newSession: true, payments: [] }));
    await expect(sendWaiting(owner)).resolves.toBe(2);
    expect(api.quickPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 200, idempotencyKey: 'pay-s1' }),
      't1',
    );
    expect(api.quickFinish.mock.calls.map(([body]) => body.sheetId)).toEqual(['s1', 's2']);
    expect(api.quickFinish.mock.calls[0]![0].takenAt).toBe('2026-12-31T16:00:00.000Z');
    expect(readWaiting(owner)).toEqual([]);
  });

  it('keeps everything while the platform cannot be reached, with the same keys', async () => {
    addWaiting(owner, sheet('s1'));
    api.quickFinish.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(sendWaiting(owner)).resolves.toBe(0);
    expect(readWaiting(owner)).toEqual([sheet('s1')]);
    await expect(sendWaiting(owner)).resolves.toBe(1);
    expect(api.quickPayment.mock.calls.map(([p]) => p.idempotencyKey)).toEqual([
      'pay-s1',
      'pay-s1',
    ]);
  });

  it('keeps a refused attendance with its reason, never sends it again, and goes on with the next', async () => {
    addWaiting(owner, sheet('s1', { payments: [] }));
    addWaiting(owner, sheet('s2', { payments: [] }));
    api.quickFinish.mockRejectedValueOnce(new ApiError('closed', 400, 'ATTENDANCE_CLOSED'));
    await expect(sendWaiting(owner)).resolves.toBe(1);
    expect(readWaiting(owner)).toEqual([
      expect.objectContaining({ sheetId: 's1', problem: 'closed' }),
    ]);
    await sendWaiting(owner);
    expect(api.quickFinish).toHaveBeenCalledTimes(2);
  });

  it('saves the attendance even when a payment is refused, and reports the payment', async () => {
    addWaiting(owner, sheet('s1'));
    api.quickPayment.mockRejectedValueOnce(new ApiError('more than owed', 400));
    await sendWaiting(owner);
    expect(api.quickFinish).toHaveBeenCalledTimes(1);
    expect(readWaiting(owner)[0]!.refusedPayments).toEqual([
      expect.objectContaining({ playerId: 'p1', reason: 'more than owed' }),
    ]);
  });

  it('belongs to who took it', () => {
    addWaiting(owner, sheet('s1'));
    expect(readWaiting({ ...owner, userId: 'someone-else' })).toEqual([]);
  });

  it('shows waiting players as finished and what they paid as not owed', () => {
    const seen = withWaiting(roster, [sheet('s1')]);
    expect(seen.players[0]).toMatchObject({
      today: { groupId: 'g1', status: 'PRESENT', locked: true, sessionId: '' },
      money: { outstanding: 300, paidToday: 200 },
    });
    expect(seen.groups.map((g) => g.closedToday)).toEqual([true, false]);
    // A refused one is not saved, so its players are open again.
    expect(withWaiting(roster, [sheet('s1', { problem: 'closed' })])).toBe(roster);
  });
});

describe('the list kept on the device', () => {
  it('starts clean on another day and is dropped after a week', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 18));
    saveRosterCopy(owner, roster);
    expect(loadRosterCopy(owner)!.roster).toEqual(roster);
    const next = loadRosterCopy(owner, new Date(2027, 0, 1, 18))!.roster;
    expect(next.date).toBe('2027-01-01');
    expect(next.players[1]!.today).toBeNull();
    expect(next.groups[0]).toMatchObject({ trainsToday: false, todayTimes: [] });
    expect(loadRosterCopy(owner, new Date(2027, 0, 9))).toBeNull();
    vi.useRealTimers();
  });

  it('leaves the device on sign-out, while attendance still to be sent stays', () => {
    saveRosterCopy(owner, roster);
    addWaiting(owner, sheet('s1'));
    expect(hasRosterCopy()).toBe(true);
    forgetRosterCopies();
    expect(hasRosterCopy()).toBe(false);
    expect(readWaiting(owner)).toHaveLength(1);
  });

  it('knows a lost connection from a refusal, and the day of the device', () => {
    expect(isConnectionProblem(new TypeError('Failed to fetch'))).toBe(true);
    expect(isConnectionProblem(new ApiError('down', 503))).toBe(true);
    expect(isConnectionProblem(new ApiError('no', 400))).toBe(false);
    expect(deviceDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
