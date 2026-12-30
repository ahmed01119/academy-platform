import type {
  QuickAttendanceFinishRequest,
  QuickAttendanceStatus,
  QuickPaymentRequest,
  QuickPlayerMoney,
  QuickRosterGroup,
  QuickRosterPlayer,
  QuickRosterResponse,
} from '@academy/shared';

/*
 * Academy-wide quick attendance (owner decisions 2026-12-28): pure helpers for the screen, so the rules are tested
 * without a browser. Marks live on the device until "finish", so leaving to register a player and coming back keeps
 * them. A player's marks can go only to groups of branches he is enrolled in.
 */

export interface QuickDraft {
  /** playerId → status */
  marks: Record<string, QuickAttendanceStatus>;
  /** playerId → the group the coach picked for him (only when it is not obvious). */
  groups: Record<string, string>;
  /** Another session is being taken after today's was finished (2026-12-30). */
  newSession?: boolean;
  /** The last finish sent, so sending the same one again never saves it twice. */
  finish?: SaveAttempt;
}

/** Retrying the same save keeps its key (the API saves a key once); any change makes it a new save. */
export interface SaveAttempt {
  payload: string;
  key: string;
}

export function saveAttempt(
  previous: SaveAttempt | null | undefined,
  payload: string,
  newKey: () => string,
): SaveAttempt {
  return previous?.payload === payload ? previous : { payload, key: newKey() };
}

export const EMPTY_DRAFT: QuickDraft = { marks: {}, groups: {} };

/**
 * The group a player's mark goes to without asking: the one of his groups that trains today, or his only group.
 * Null when he has none, or several of his groups train today (or several groups and none trains): the coach picks.
 */
export function autoGroupFor(player: QuickRosterPlayer, groups: QuickRosterGroup[]): string | null {
  const own = groups.filter((g) => player.groupIds.includes(g.id));
  const trainingToday = own.filter((g) => g.trainsToday);
  if (trainingToday.length === 1) return trainingToday[0]!.id;
  if (trainingToday.length === 0 && own.length === 1) return own[0]!.id;
  return null;
}

/** The groups a player's mark may go to: those of the branches he is enrolled in. */
export function groupOptionsFor(
  player: QuickRosterPlayer,
  groups: QuickRosterGroup[],
): QuickRosterGroup[] {
  return groups.filter((g) => player.branchIds.includes(g.branchId));
}

/** The group a marked player is counted in: the user's choice, else the automatic one. */
export function groupForPlayer(
  player: QuickRosterPlayer,
  groups: QuickRosterGroup[],
  draft: QuickDraft,
): string | null {
  const chosen = draft.groups[player.id];
  if (chosen && groupOptionsFor(player, groups).some((g) => g.id === chosen)) return chosen;
  return autoGroupFor(player, groups);
}

/**
 * The roster as another session of the same day sees it (2026-12-30): the finished sessions no longer lock their
 * players and groups. They stay saved as they are.
 */
export function asNewSession(roster: QuickRosterResponse): QuickRosterResponse {
  return {
    ...roster,
    groups: roster.groups.map((g) => ({ ...g, closedToday: false, closedSessionId: null })),
    players: roster.players.map((p) => (p.today?.locked ? { ...p, today: null } : p)),
  };
}

/** Starts another session: the finished marks are left behind, whatever was not saved yet is kept. */
export function newSessionDraft(players: QuickRosterPlayer[], draft: QuickDraft): QuickDraft {
  const locked = new Set(players.filter((p) => p.today?.locked).map((p) => p.id));
  const keep = <T>(map: Record<string, T>) =>
    Object.fromEntries(Object.entries(map).filter(([id]) => !locked.has(id)));
  return { marks: keep(draft.marks), groups: keep(draft.groups), newSession: true };
}

/** The screen's starting point: what was already recorded today, with the device's unsaved marks on top. */
export function mergeDraft(players: QuickRosterPlayer[], saved: QuickDraft | null): QuickDraft {
  const draft: QuickDraft = {
    marks: {},
    groups: {},
    ...(saved?.newSession ? { newSession: true } : {}),
    ...(saved?.finish ? { finish: saved.finish } : {}),
  };
  for (const p of players) {
    if (p.today) {
      draft.marks[p.id] = p.today.status;
      draft.groups[p.id] = p.today.groupId;
    }
  }
  if (saved) {
    // A player whose session is closed keeps what was saved: only a change request alters it.
    const editable = new Set(players.filter((p) => !p.today?.locked).map((p) => p.id));
    for (const [id, status] of Object.entries(saved.marks))
      if (editable.has(id)) draft.marks[id] = status;
    for (const [id, groupId] of Object.entries(saved.groups))
      if (editable.has(id)) draft.groups[id] = groupId;
  }
  return draft;
}

export interface FinishPlan {
  marks: QuickAttendanceFinishRequest['marks'];
  /** Marked players whose group the coach still has to pick. */
  needGroup: string[];
  /** Marked players whose group's session of today is already closed: they need a change request instead. */
  closedGroup: string[];
}

export function buildFinishPlan(
  players: QuickRosterPlayer[],
  groups: QuickRosterGroup[],
  draft: QuickDraft,
): FinishPlan {
  const marks: FinishPlan['marks'] = [];
  const needGroup: string[] = [];
  const closedGroup: string[] = [];
  for (const p of players) {
    const status = draft.marks[p.id];
    // Recorded in a closed session: final (owner decision 2026-12-28), not sent again.
    if (!status || p.today?.locked) continue;
    const groupId = groupForPlayer(p, groups, draft);
    if (!groupId) needGroup.push(p.id);
    else if (groups.find((g) => g.id === groupId)?.closedToday) closedGroup.push(p.id);
    else marks.push({ playerId: p.id, groupId, status });
  }
  return { marks, needGroup, closedGroup };
}

export interface GroupPreview {
  groupId: string;
  groupName: string;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** Members of the group who were not marked and will be recorded absent. */
  unmarkedMembers: number;
}

/** What finishing will record, per group (mirrors the API: unmarked members of a group with a session → absent). */
export function previewFinish(
  players: QuickRosterPlayer[],
  groups: QuickRosterGroup[],
  plan: FinishPlan,
): GroupPreview[] {
  const byGroup = new Map<string, GroupPreview>();
  const markedIn = new Map(plan.marks.map((m) => [m.playerId, m.groupId]));
  for (const m of plan.marks) {
    const g = groups.find((x) => x.id === m.groupId);
    if (!g) continue;
    const row =
      byGroup.get(g.id) ??
      ({
        groupId: g.id,
        groupName: g.name,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        unmarkedMembers: 0,
      } as GroupPreview);
    if (m.status === 'PRESENT') row.present += 1;
    else if (m.status === 'LATE') row.late += 1;
    else if (m.status === 'ABSENT') row.absent += 1;
    else row.excused += 1;
    byGroup.set(g.id, row);
  }
  for (const row of byGroup.values()) {
    row.unmarkedMembers = players.filter(
      (p) => p.groupIds.includes(row.groupId) && !markedIn.has(p.id),
    ).length;
  }
  return [...byGroup.values()].sort((a, b) => a.groupName.localeCompare(b.groupName));
}

/** Where the device keeps the unsaved marks of the academy for one day. */
export function draftKey(tenantId: string, date: string): string {
  return `academy_quick_attendance:${tenantId}:${date}`;
}

export function loadDraft(key: string): QuickDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuickDraft>;
    return {
      marks: parsed.marks ?? {},
      groups: parsed.groups ?? {},
      ...(parsed.newSession ? { newSession: true } : {}),
      ...(parsed.finish ? { finish: parsed.finish } : {}),
    };
  } catch {
    return null;
  }
}

export function saveDraft(key: string, draft: QuickDraft): void {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Private mode or full storage: the marks still work for this visit.
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * An amount typed next to a player (owner decision 2026-12-29): Arabic or English digits, at most 2 decimals. Null when
 * it is empty or not a positive amount.
 */
export function parseAmount(text: string): number | null {
  const plain = text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
    .replace(/[٬,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  const value = Number(plain);
  return value > 0 && value <= 1_000_000 ? value : null;
}

export type PaymentMethod = NonNullable<QuickPaymentRequest['paymentMethod']>;

/** What is typed in a player's payment field. */
export interface PaymentEntry {
  text: string;
  method: PaymentMethod;
}

export const EMPTY_PAYMENT: PaymentEntry = { text: '', method: 'CASH' };

/** Why a typed amount cannot be recorded: not an amount, or more than he owes. Null when it can, or nothing is typed. */
export function paymentProblem(text: string, owed: number): 'NOT_AN_AMOUNT' | 'TOO_MUCH' | null {
  if (text.trim() === '') return null;
  const amount = parseAmount(text);
  if (amount === null) return 'NOT_AN_AMOUNT';
  return amount > owed ? 'TOO_MUCH' : null;
}

/** The typed amounts not recorded yet: finishing records the valid ones, and waits while one cannot be recorded. */
export function pendingPayments(
  entries: Record<string, PaymentEntry>,
  owedBy: (playerId: string) => number,
): {
  ready: Array<{ playerId: string; amount: number; method: PaymentMethod }>;
  invalid: string[];
} {
  const ready: Array<{ playerId: string; amount: number; method: PaymentMethod }> = [];
  const invalid: string[] = [];
  for (const [playerId, { text, method }] of Object.entries(entries)) {
    if (text.trim() === '') continue;
    if (paymentProblem(text, owedBy(playerId))) invalid.push(playerId);
    else ready.push({ playerId, amount: parseAmount(text)!, method });
  }
  return { ready, invalid };
}

/** Chosen in place of a plan: the academy's unified subscription (2026-12-30). */
export const UNIFIED = 'UNIFIED';

/** Chosen in place of a plan: the player pays no subscription (2026-12-30). */
export const EXEMPT = 'EXEMPT';

/** A subscription being chosen: the unified one, a plan, an exemption, or the monthly amount typed. */
export interface FeeChoice {
  planId: string;
  text: string;
}

export const EMPTY_FEE: FeeChoice = { planId: '', text: '' };

/** What an exemption does to months not paid, said before it is saved. */
export const EXEMPT_HINT = {
  ar: 'لو مدفعش أي حاجة قبل كده، كل اللي عليه هيتشال. لو دفع قبل كده، الشهور القديمة هتفضل عليه، ولو دافع شهره الحالي الإعفاء يبدأ من الشهر الجاي.',
  en: 'If he never paid, everything he owes is cleared. Otherwise older months stay owed, and when his current month is paid the exemption starts with the next one.',
};

export function exemptLabel(from: string, isAr: boolean): string {
  return isAr ? `معفي من الاشتراك من ${from}` : `Exempt since ${from}`;
}

/** What the choice starts on: the unified subscription when the academy has one. */
export function defaultFee(unifiedFee: number | null | undefined): FeeChoice {
  return unifiedFee ? { planId: UNIFIED, text: '' } : EMPTY_FEE;
}

/** What a player may pay now: what he owes, or his first unified month before it has started (2026-12-30). */
export function payableBy(
  money: QuickPlayerMoney | null | undefined,
  unifiedFee: number | null | undefined,
): number {
  if (!money) return 0;
  return money.subscription ? money.outstanding : (unifiedFee ?? 0);
}

/** The chosen subscription as the API takes it; null while it is not complete. */
export function readFee(
  choice: FeeChoice,
): { unified: true } | { exempt: true } | { planId: string } | { feeAmount: number } | null {
  if (choice.planId === EXEMPT) return { exempt: true };
  if (choice.planId === UNIFIED) return { unified: true };
  if (choice.planId) return { planId: choice.planId };
  const feeAmount = parseAmount(choice.text);
  return feeAmount === null ? null : { feeAmount };
}

/** Case- and diacritics-tolerant name search (Arabic and English). */
export function matchesSearch(name: string, query: string): boolean {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .trim();
  const q = normalize(query);
  return !q || normalize(name).includes(q);
}
