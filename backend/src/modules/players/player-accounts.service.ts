import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantTransactionClient } from '@academy/database';
import {
  ErrorCode,
  phoneKey,
  type CreatedAccountResult,
  type CreatePlayerAccountRequest,
  type JoinRequestMatch,
  type TenantContext,
} from '@academy/shared';
import { ACADEMY_BRAND_SELECT } from '../../common/academy-brand';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { withProvisionErrors } from '../auth/provisioned-account';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';
import { canViewSensitivePlayerData } from './player-sensitive-data';
import { matchReasons, type RequestedPlayer } from './request-matching';

/** Suggestions shown for one join request. */
const MAX_MATCHES = 5;

type MatchableRequest = RequestedPlayer & { requesterType: string };

/**
 * Sign-in accounts for players the academy registered without an e-mail (owner decision 2027-01-01): staff add one
 * later, or link the applicant of a join request to the player already registered. Either way the player keeps the same
 * record, with its attendance, evaluations and payments.
 */
@Injectable()
export class PlayerAccountsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(PasswordService) private readonly passwordService: PasswordService,
    @Inject(EmailService) private readonly emailService: EmailService,
  ) {}

  /** Creates an account on an existing player or guardian record and e-mails its first password. */
  async createAccount(
    tenantContext: TenantContext,
    playerId: string,
    dto: CreatePlayerAccountRequest,
  ): Promise<CreatedAccountResult> {
    const { tenantId, actorUserId } = tenantContext;
    // Hashed before the transaction (argon2 is slow).
    const passwordHash = await this.passwordService.hash(dto.password);

    const created = await this.prisma.withTenantTransaction(
      { tenantId, actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: { tenantId_id: { tenantId, id: playerId } },
          select: {
            firstName: true,
            lastName: true,
            guardians: {
              where: { id: dto.guardianId ?? undefined },
              select: { id: true, firstName: true, lastName: true, phone: true, email: true },
            },
            enrollments: { where: { status: 'ACTIVE' }, select: { branchId: true } },
          },
        });
        if (!player) {
          throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Player not found' });
        }
        this.assertInBranch(tenantContext, player.enrollments);

        const guardian = dto.guardianId ? player.guardians[0] : undefined;
        if (dto.guardianId && !guardian) {
          throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Guardian not found' });
        }
        const holder = guardian ?? player;
        const name = `${holder.firstName} ${holder.lastName}`.replace(/\s+-$/, '').trim();

        // tenant_provision_account re-checks the creator, refuses a record that has an account and an address in use.
        const [row] = await withProvisionErrors(
          () => tx.$queryRaw<Array<{ id: string }>>`
            SELECT public.tenant_provision_account(
              ${dto.email}, ${name}, ${guardian?.phone ?? null}, ${passwordHash}, NULL, NULL::uuid,
              ${guardian ? null : playerId}::uuid, ${guardian?.id ?? null}::uuid
            )::text AS id`,
        );
        if (guardian && !guardian.email) {
          await tx.guardian.update({
            where: { tenantId_id: { tenantId, id: guardian.id } },
            data: { email: dto.email },
          });
        }

        await this.auditService.logEvent(
          {
            tenantId,
            actorUserId,
            action: 'PLAYER_ACCOUNT_CREATE',
            resourceType: guardian ? 'Guardian' : 'Player',
            resourceId: guardian?.id ?? playerId,
            metadata: { playerId, userId: row!.id },
          },
          tx,
        );
        const academy = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: ACADEMY_BRAND_SELECT,
        });
        return { userId: row!.id, name, academy };
      },
    );

    // After the commit: a delivery failure never undoes the account, and staff are told to hand the password over.
    const sent = await this.emailService
      .sendAccountCreated({
        to: dto.email,
        name: created.name,
        password: dto.password,
        role: dto.guardianId ? 'GUARDIAN' : 'PLAYER',
        academyName: created.academy?.name,
        brand: created.academy,
      })
      .catch(() => ({ status: 'FAILED' as const }));
    return {
      userId: created.userId,
      email: dto.email,
      emailDelivered: sent.status === 'SENT',
      deliveryStatus: sent.status,
    };
  }

  /** Registered players who may be the one in this join request, the likeliest first. */
  async findRequestMatches(
    tenantContext: TenantContext,
    requestId: string,
  ): Promise<JoinRequestMatch[]> {
    const { tenantId, actorUserId } = tenantContext;
    return this.prisma.withTenantTransaction({ tenantId, actorUserId }, async (tx) => {
      if (tenantContext.role === 'COACH') {
        const membership = await tx.tenantMembership.findUnique({
          where: { tenantId_userId: { tenantId, userId: actorUserId } },
          select: { canReviewApplications: true },
        });
        if (!membership?.canReviewApplications) {
          throw new ForbiddenException({
            code: ErrorCode.INSUFFICIENT_PERMISSIONS,
            message: 'Coach has not been delegated permission to review player applications',
          });
        }
      }
      const request = await tx.playerRegistrationRequest.findFirst({
        where: { id: requestId, tenantId },
        select: {
          playerName: true,
          contactPhone: true,
          nationalId: true,
          requesterType: true,
          applicantUserId: true,
        },
      });
      if (!request) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'Player registration request not found in this academy',
        });
      }
      // A request without an account has nothing to link.
      if (!request.applicantUserId) return [];
      return (await this.matches(tx, tenantContext, request)).slice(0, MAX_MATCHES);
    });
  }

  /**
   * The registered player a reviewer chose for a request. Only a suggested one is accepted, so a reviewer cannot give
   * an applicant the record of an unrelated child.
   */
  async chosenPlayer(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    request: MatchableRequest,
    playerId: string,
  ) {
    const player = await tx.player.findFirst({
      where: { tenantId: tenantContext.tenantId, id: playerId },
    });
    if (!player) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Player not found' });
    }
    if (request.requesterType === 'PLAYER' && player.userId) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'This player already has a sign-in account.',
      });
    }
    const [match] = await this.matches(tx, tenantContext, request, playerId);
    if (!match) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'This registered player does not match the join request',
      });
    }
    return player;
  }

  /** The guardian record the academy already has for this phone, when no account uses it yet. */
  async unlinkedGuardian(
    tx: TenantTransactionClient,
    tenantId: string,
    playerId: string,
    phone: string | null,
  ): Promise<string | null> {
    if (!phone) return null;
    const guardians = await tx.guardian.findMany({
      where: { tenantId, playerId, userId: null },
      select: { id: true, phone: true },
      orderBy: { isPrimary: 'desc' },
    });
    const key = phoneKey(phone);
    return (key.length === 10 && guardians.find((g) => phoneKey(g.phone) === key)?.id) || null;
  }

  private async matches(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    request: MatchableRequest,
    playerId?: string,
  ): Promise<JoinRequestMatch[]> {
    const players = await tx.player.findMany({
      where: {
        tenantId: tenantContext.tenantId,
        ...(playerId ? { id: playerId } : {}),
        // A player has one account; a child may have several guardians.
        ...(request.requesterType === 'PLAYER' ? { userId: null } : {}),
        ...(tenantContext.branchId
          ? { enrollments: { some: { branchId: tenantContext.branchId, status: 'ACTIVE' } } }
          : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dateOfBirth: true,
        nationalId: true,
        status: true,
        emergencyContactPhone: true,
        guardians: { select: { phone: true } },
        enrollments: {
          where: { status: 'ACTIVE' },
          take: 1,
          select: { branch: { select: { name: true } } },
        },
      },
    });
    const canViewSensitive = canViewSensitivePlayerData(tenantContext);
    return players
      .map((p): JoinRequestMatch => ({
        playerId: p.id,
        playerName: `${p.firstName} ${p.lastName}`.replace(/\s+-$/, ''),
        birthYear: p.dateOfBirth.getUTCFullYear(),
        branchName: p.enrollments[0]?.branch.name ?? null,
        status: p.status,
        // Whether a national ID is on file is itself sensitive.
        reasons: matchReasons(
          { ...request, nationalId: canViewSensitive ? request.nationalId : null },
          { ...p, phones: [p.emergencyContactPhone, ...p.guardians.map((g) => g.phone)] },
        ),
      }))
      .filter((m) => m.reasons.length > 0)
      .sort(
        (a, b) =>
          b.reasons.length - a.reasons.length ||
          Number(b.reasons.includes('NAME')) - Number(a.reasons.includes('NAME')),
      );
  }

  private assertInBranch(tenantContext: TenantContext, enrollments: Array<{ branchId: string }>) {
    if (tenantContext.branchId && !enrollments.some((e) => e.branchId === tenantContext.branchId)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Cannot update player outside your assigned branch',
      });
    }
  }
}
