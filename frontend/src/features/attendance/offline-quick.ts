import type { QuickAttendanceFinishRequest, QuickRosterResponse } from '@academy/shared';
import { ApiError } from '@/lib/http/api-error';
import { attendanceApi } from './api';
import type { PaymentMethod } from './quick-roster';

/*
 * Quick attendance without a connection (owner request 2026-12-31). The device keeps the last list of players, and an
 * attendance finished offline waits here until it can be sent, with the amounts typed in it. Every item keeps the key
 * the API saves once, so sending again after a lost answer records nothing twice. What waits belongs to the user who
 * took it: nobody else signed in on the device sends it.
 */

export interface WaitingPayment {
  playerId: string;
  amount: number;
  method: PaymentMethod;
  branchId?: string;
  /** The finished session he pays for, when it is not the one being saved. */
  sessionId?: string;
  /** The idempotency key of the payment. */
  key: string;
}

export interface WaitingSheet {
  sheetId: string;
  date: string;
  takenAt: string;
  newSession?: boolean;
  marks: QuickAttendanceFinishRequest['marks'];
  payments: WaitingPayment[];
  /** Why the API refused the attendance for good; it stays on the device until the user decides. */
  problem?: string;
  /** Payments the API refused: the attendance was saved without them. */
  refusedPayments?: Array<WaitingPayment & { reason: string }>;
}

export interface Owner {
  tenantId: string;
  userId: string;
}

/** Sent on the window when what waits on the device has changed. */
export const WAITING_CHANGED = 'academy:quick-waiting';

const ROSTER_PREFIX = 'academy_quick_roster:';
const WAITING_PREFIX = 'academy_quick_waiting:';
/** An older copy of the players is more likely wrong than useful. */
const ROSTER_DAYS = 7;

/** The request did not reach the platform, or the platform could not answer now: worth sending again later. */
export function isConnectionProblem(err: unknown): boolean {
  if (err instanceof ApiError) return [502, 503, 504].includes(err.statusCode);
  // What `fetch` throws when the network fails.
  return err instanceof TypeError;
}

/** Refused for a reason that sending the same thing again cannot change. */
function isRefusal(err: unknown): err is ApiError {
  return (
    err instanceof ApiError &&
    err.statusCode >= 400 &&
    err.statusCode < 500 &&
    ![401, 408, 429].includes(err.statusCode)
  );
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function keep(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Today on the device: the academy's own day is not known without the API. */
export function deviceDate(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

const rosterKey = (o: Owner) => `${ROSTER_PREFIX}${o.tenantId}:${o.userId}`;

export function saveRosterCopy(owner: Owner, roster: QuickRosterResponse): void {
  keep(rosterKey(owner), { savedAt: new Date().toISOString(), roster });
}

/**
 * The players as last seen on this device. A copy of an earlier day starts clean: its marks, finished sessions and
 * timetable were that day's.
 */
export function loadRosterCopy(
  owner: Owner,
  now: Date = new Date(),
): { savedAt: string; roster: QuickRosterResponse } | null {
  const copy = read<{ savedAt: string; roster: QuickRosterResponse }>(rosterKey(owner));
  if (!copy?.roster?.players) return null;
  if (now.getTime() - Date.parse(copy.savedAt) > ROSTER_DAYS * 24 * 60 * 60 * 1000) return null;
  const today = deviceDate(now);
  if (copy.roster.date === today) return copy;
  return {
    savedAt: copy.savedAt,
    roster: {
      ...copy.roster,
      date: today,
      groups: copy.roster.groups.map((g) => ({
        ...g,
        trainsToday: false,
        todayTimes: [],
        closedToday: false,
        closedSessionId: null,
      })),
      players: copy.roster.players.map((p) => ({ ...p, today: null })),
    },
  };
}

/** There is a list on this device to take attendance with. */
export function hasRosterCopy(): boolean {
  try {
    return Object.keys(localStorage).some((key) => key.startsWith(ROSTER_PREFIX));
  } catch {
    return false;
  }
}

/** Signing out: the players' names leave the device. Attendance still to be sent (no names in it) stays. */
export function forgetRosterCopies(): void {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(ROSTER_PREFIX)) localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing was kept either.
  }
}

const waitingKey = (o: Owner) => `${WAITING_PREFIX}${o.tenantId}:${o.userId}`;

export function readWaiting(owner: Owner): WaitingSheet[] {
  const list = read<WaitingSheet[]>(waitingKey(owner));
  return Array.isArray(list) ? list : [];
}

function writeWaiting(owner: Owner, list: WaitingSheet[]): boolean {
  let ok = true;
  if (list.length > 0) ok = keep(waitingKey(owner), list);
  else
    try {
      localStorage.removeItem(waitingKey(owner));
    } catch {
      ok = false;
    }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WAITING_CHANGED));
  return ok;
}

/** Keeps a finished attendance until it can be sent. False when the device could not store it. */
export function addWaiting(owner: Owner, sheet: WaitingSheet): boolean {
  const others = readWaiting(owner).filter((s) => s.sheetId !== sheet.sheetId);
  return writeWaiting(owner, [...others, sheet]);
}

export function removeWaiting(owner: Owner, sheetId: string): void {
  writeWaiting(
    owner,
    readWaiting(owner).filter((s) => s.sheetId !== sheetId),
  );
}

function updateWaiting(owner: Owner, sheetId: string, change: (s: WaitingSheet) => WaitingSheet) {
  writeWaiting(
    owner,
    readWaiting(owner).map((s) => (s.sheetId === sheetId ? change(s) : s)),
  );
}

/** Still to be sent, as opposed to answered with a problem the user has to look at. */
export const isToSend = (s: WaitingSheet) => !s.problem && !s.refusedPayments;

let sending: Promise<number> | null = null;

/** Sends what waits, oldest first. Returns how many were saved; stops at the first connection problem. */
export function sendWaiting(owner: Owner): Promise<number> {
  sending ??= send(owner).finally(() => {
    sending = null;
  });
  return sending;
}

async function send(owner: Owner): Promise<number> {
  let saved = 0;
  for (const sheet of readWaiting(owner).filter(isToSend)) {
    const refused: NonNullable<WaitingSheet['refusedPayments']> = [];
    // The money first, as online: it then joins the session being saved.
    for (const payment of sheet.payments) {
      try {
        await attendanceApi.quickPayment(
          {
            playerId: payment.playerId,
            amount: payment.amount,
            paymentMethod: payment.method,
            branchId: payment.branchId,
            sessionId: payment.sessionId,
            idempotencyKey: payment.key,
          },
          owner.tenantId,
        );
      } catch (err) {
        if (!isRefusal(err)) return saved;
        refused.push({ ...payment, reason: err.message });
      }
    }
    try {
      await attendanceApi.quickFinish(
        {
          date: sheet.date,
          marks: sheet.marks,
          sheetId: sheet.sheetId,
          takenAt: sheet.takenAt,
          ...(sheet.newSession ? { newSession: true } : {}),
        },
        owner.tenantId,
      );
    } catch (err) {
      if (!isRefusal(err)) return saved;
      updateWaiting(owner, sheet.sheetId, (s) => ({
        ...s,
        problem: err.message,
        payments: [],
        ...(refused.length > 0 ? { refusedPayments: refused } : {}),
      }));
      continue;
    }
    saved += 1;
    if (refused.length > 0)
      updateWaiting(owner, sheet.sheetId, (s) => ({
        ...s,
        payments: [],
        refusedPayments: refused,
      }));
    else removeWaiting(owner, sheet.sheetId);
  }
  return saved;
}

/** The list as it is once what waits is counted: those players and groups are finished, and what they paid is not owed. */
export function withWaiting(
  roster: QuickRosterResponse,
  waiting: WaitingSheet[],
): QuickRosterResponse {
  const sheets = waiting.filter((s) => isToSend(s) && s.date === roster.date);
  if (sheets.length === 0) return roster;
  const markOf = new Map(sheets.flatMap((s) => s.marks.map((m) => [m.playerId, m] as const)));
  const finished = new Set([...markOf.values()].map((m) => m.groupId));
  const paid = new Map<string, number>();
  for (const p of sheets.flatMap((s) => s.payments))
    paid.set(p.playerId, (paid.get(p.playerId) ?? 0) + p.amount);
  return {
    ...roster,
    groups: roster.groups.map((g) => (finished.has(g.id) ? { ...g, closedToday: true } : g)),
    players: roster.players.map((p) => {
      const mark = markOf.get(p.id);
      const amount = paid.get(p.id) ?? 0;
      return {
        ...p,
        // No session yet, so nothing to correct until it is sent.
        ...(mark
          ? { today: { groupId: mark.groupId, sessionId: '', status: mark.status, locked: true } }
          : {}),
        ...(p.money && amount > 0
          ? {
              money: {
                ...p.money,
                outstanding: Math.max(0, p.money.outstanding - amount),
                paidToday: p.money.paidToday + amount,
              },
            }
          : {}),
      };
    }),
  };
}
