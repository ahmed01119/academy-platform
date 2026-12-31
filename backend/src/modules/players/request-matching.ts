import { nameKey, phoneKey, type JoinRequestMatchReason } from '@academy/shared';

/** What a join request says about the player. */
export interface RequestedPlayer {
  playerName: string;
  contactPhone: string | null;
  nationalId: string | null;
}

/** What the academy has on a registered player. */
export interface RegisteredPlayer {
  firstName: string;
  lastName: string;
  nationalId: string | null;
  phones: string[];
}

/** '-' stands for a last name nobody typed. */
const nameParts = (name: string) =>
  nameKey(name)
    .split(' ')
    .filter((part) => part && part !== '-');

/** The same name, or the same start: "Adam Ali" and "Adam Ali Hassan". One word alone is never enough. */
export function isSameName(a: string, b: string): boolean {
  const [short, long] = [nameParts(a), nameParts(b)].sort((x, y) => x.length - y.length) as [
    string[],
    string[],
  ];
  return short.length >= 2 && short.every((part, i) => part === long[i]);
}

const isSamePhone = (a: string, b: string) =>
  phoneKey(a).length === 10 && phoneKey(a) === phoneKey(b);

/**
 * Why a registered player may be the one in a join request; empty when nothing points to them. A suggestion only: two
 * children can share a name and brothers share a phone, so a person at the academy decides (K9).
 */
export function matchReasons(
  request: RequestedPlayer,
  player: RegisteredPlayer,
): JoinRequestMatchReason[] {
  const reasons: JoinRequestMatchReason[] = [];
  const nationalId = request.nationalId?.trim();
  if (nationalId && nationalId === player.nationalId?.trim()) reasons.push('NATIONAL_ID');
  if (isSameName(request.playerName, `${player.firstName} ${player.lastName}`)) {
    reasons.push('NAME');
  }
  const phone = request.contactPhone;
  if (phone && player.phones.some((known) => isSamePhone(phone, known))) reasons.push('PHONE');
  return reasons;
}
