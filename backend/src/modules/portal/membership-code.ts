import { BadRequestException, ConflictException } from '@nestjs/common';
import type { TenantTransactionClient } from '@academy/database';
import { ErrorCode, nameKey, phoneKey, type CreatePlayerJoinRequest } from '@academy/shared';
import { databaseFunctionErrorCode } from '../../common/db-function-error';
import { isSameName } from '../players/request-matching';

/**
 * Signing up with the membership code of a registered player (owner request 2027-01-01). Links the transaction's actor
 * to that player, or to the child's guardian record, when the code, the player's name and the phone all match what the
 * academy has. Null when only the phone differs: the applicant then sends an ordinary request. A wrong code or name is
 * refused with one message, so the form tells nobody whose code it is.
 */
export async function linkByMembershipCode(
  tx: TenantTransactionClient,
  dto: CreatePlayerJoinRequest & { membershipCode: string },
): Promise<{ playerId: string; tenantName: string } | null> {
  const [player] = await tx.$queryRaw<
    Array<{ first_name: string; last_name: string; has_account: boolean }>
  >`SELECT first_name, last_name, has_account
    FROM public.membership_code_player(${dto.tenantId}::uuid, ${dto.membershipCode})`;
  const registeredName = player && `${player.first_name} ${player.last_name}`.replace(/\s+-$/, '');
  if (
    !registeredName ||
    !(
      nameKey(registeredName) === nameKey(dto.playerName) ||
      isSameName(registeredName, dto.playerName)
    )
  ) {
    throw new BadRequestException({
      code: ErrorCode.MEMBERSHIP_CODE_INVALID,
      message: 'The membership code and the player name do not match a player of this academy',
    });
  }
  const alreadyLinked = () =>
    new ConflictException({
      code: ErrorCode.MEMBERSHIP_ALREADY_LINKED,
      message: 'This player already has a sign-in account',
    });
  if (dto.requesterType !== 'GUARDIAN' && player.has_account) throw alreadyLinked();

  try {
    const [linked] = await tx.$queryRaw<Array<{ player_id: string; tenant_name: string }>>`
      SELECT player_id::text AS player_id, tenant_name
      FROM public.redeem_membership_code(
        ${dto.tenantId}::uuid, ${dto.membershipCode}, ${dto.requesterType}, ${phoneKey(dto.contactPhone ?? '')}
      )`;
    return linked ? { playerId: linked.player_id, tenantName: linked.tenant_name } : null;
  } catch (err) {
    if (databaseFunctionErrorCode(err, ['RECORD_ALREADY_LINKED'])) throw alreadyLinked();
    throw err;
  }
}
