import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { TenantTransactionClient } from '@academy/database';
import type { GroupOccurrenceStatus } from '@academy/shared';
import { PrismaService } from '../database/prisma.service';
import {
  addDays,
  buildGroupCalendar,
  formatDay,
  TIMETABLE_CHANGE_SELECT,
  todayInCairo,
  WEEKLY_SLOT_SELECT,
} from '../groups/group-calendar';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import {
  ErrorCode,
  type GuardianChildSummary,
  type GuardianPortalData,
  type PlayerPortalEvaluation,
  type PlayerPortalProfile,
  type PlayerQrCardResponse,
  type TenantContext,
  type CreatePlayerJoinRequest,
  type PlayerJoinRequestItem,
  type ApplicationStatus,
  type JoinRequesterType,
} from '@academy/shared';
import { RedisService } from '../redis/redis.service';
import { PasswordService } from '../auth/password.service';
import { insertApplicantAccount, isDuplicateEmailError } from '../auth/applicant-account';
import { EmailCodeService } from '../auth/email-code.service';
import { ACADEMY_BRAND_SELECT, loadAcademyBrand } from '../../common/academy-brand';
import { rateLimitIpKey } from '../../common/client-ip';
import { databaseFunctionErrorCode, singleRow } from '../../common/db-function-error';
import { linkByMembershipCode } from './membership-code';

const PORTAL_ACADEMY_SELECT = { id: true, slug: true, ...ACADEMY_BRAND_SELECT } as const;

const CLAIM_ATTEMPT_LIMIT = 10;
const CLAIM_ATTEMPT_WINDOW_SECONDS = 60 * 60;
const CLAIM_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base 32
/** Public join form: new applicant accounts per IP and hour. */
const JOIN_ACCOUNT_LIMIT = 10;
const JOIN_ACCOUNT_WINDOW_SECONDS = 60 * 60;
/** Sign-ups with a membership code, right or wrong, per IP and per account in an hour: codes cannot be guessed. */
const MEMBERSHIP_CODE_LIMIT = 10;
const JOIN_REQUEST_ERRORS = [
  'REQUESTER_TYPE_INVALID',
  'GUARDIAN_NAME_REQUIRED',
  'PLAYER_PROFILE_EXISTS',
  'DUPLICATE_PENDING_REQUEST',
  'ACADEMY_NOT_AVAILABLE',
  'TOO_MANY_PENDING_REQUESTS',
  'APPLICANT_NOT_PERMITTED',
  'PLAYER_NAME_INVALID',
  'CONTACT_EMAIL_INVALID',
  'CONTACT_PHONE_INVALID',
  'GUARDIAN_NAME_INVALID',
  'DATE_OF_BIRTH_INVALID',
] as const;

/** Unbiased random code from the Crockford base-32 alphabet. */
export function randomClaimCode(length: number): string {
  let code = '';
  while (code.length < length) {
    const byte = crypto.randomBytes(1)[0] ?? 0;
    if (byte < 256 - (256 % CLAIM_CODE_ALPHABET.length)) {
      code += CLAIM_CODE_ALPHABET[byte % CLAIM_CODE_ALPHABET.length];
    }
  }
  return code;
}

/** SHA-256 of the normalised code (trimmed, upper-cased), the only form stored (matches M2's conversion). */
export function hashClaimCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase(), 'utf8').digest('hex');
}

/** How many published evaluations the player and guardian portals show. */
const PORTAL_RECENT_EVALUATIONS = 5;

/** Portal query for a player's latest evaluations: published only, newest first, with the evaluator's name. */
const PORTAL_EVALUATIONS_QUERY = {
  where: { isPublished: true },
  orderBy: { evaluationDate: 'desc' },
  take: PORTAL_RECENT_EVALUATIONS,
  select: {
    id: true,
    evaluationDate: true,
    evaluatorUser: { select: { name: true } },
    overallScore: true,
    technicalScore: true,
    tacticalScore: true,
    physicalScore: true,
    behavioralScore: true,
    strengths: true,
    areasForImprovement: true,
    guardianFeedback: true,
    suggestedGoals: true,
  },
} as const;

/** What the portals show of a player, with his groups, their head coaches and his branch. */
const PORTAL_PLAYER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  gender: true,
  dateOfBirth: true,
  photoUrl: true,
  status: true,
  groupMemberships: {
    where: { status: 'ACTIVE' },
    select: {
      groupId: true,
      group: {
        select: {
          name: true,
          branch: { select: { name: true } },
          coaches: {
            where: { isHeadCoach: true },
            select: { coachUser: { select: { name: true } } },
          },
        },
      },
    },
  },
  enrollments: {
    where: { status: 'ACTIVE' },
    orderBy: { startDate: 'desc' },
    take: 1,
    select: { branch: { select: { name: true } } },
  },
} as const;

interface PortalEvaluationRow {
  id: string;
  evaluationDate: Date;
  evaluatorUser: { name: string };
  overallScore: number;
  technicalScore: number;
  tacticalScore: number;
  physicalScore: number;
  behavioralScore: number;
  strengths: string | null;
  areasForImprovement: string | null;
  guardianFeedback: string | null;
  suggestedGoals: string | null;
}

/**
 * The evaluation fields players and guardians may see. Private coach notes are deliberately not copied: this is the
 * only place that decides what a portal user sees of an evaluation.
 */
export function toPortalEvaluation(e: PortalEvaluationRow): PlayerPortalEvaluation {
  return {
    id: e.id,
    evaluationDate: e.evaluationDate.toISOString().split('T')[0]!,
    evaluatorName: e.evaluatorUser.name,
    overallScore: e.overallScore,
    technicalScore: e.technicalScore,
    tacticalScore: e.tacticalScore,
    physicalScore: e.physicalScore,
    behavioralScore: e.behavioralScore,
    strengths: e.strengths,
    areasForImprovement: e.areasForImprovement,
    guardianFeedback: e.guardianFeedback,
    suggestedGoals: e.suggestedGoals,
  };
}

@Injectable()
export class PortalService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redisService: RedisService,
    @Inject(PasswordService) private readonly passwordService: PasswordService,
    @Inject(EmailCodeService) private readonly emailCodeService: EmailCodeService,
    @Optional() @Inject(EmailService) private readonly emailService?: EmailService,
    @Optional() @Inject(AuditService) private readonly auditService?: AuditService,
  ) {}

  /**
   * Retrieves player portal data for an authenticated player user.
   */
  async getPlayerPortalData(actorUserId: string): Promise<{
    profile: PlayerPortalProfile;
    upcomingSessions: Array<{
      id: string;
      sessionDate: string;
      startTime: string;
      endTime: string;
      groupName: string;
      branchName?: string;
      /** SCHEDULED, CANCELLED, MOVED (see note: the new time), RESCHEDULED or EXTRA. */
      status: GroupOccurrenceStatus;
      /** The reason of a change, or where a moved session went. */
      note: string | null;
    }>;
    attendanceSummary: {
      totalEligible: number;
      present: number;
      late: number;
      absent: number;
      attendanceRate: number;
    };
    recentEvaluations: PlayerPortalEvaluation[];
  }> {
    return this.prisma.withPortalUserTransaction({ actorUserId }, async (tx) => {
      const player = await tx.player.findFirst({
        // K3: a suspended academy's records are not shown in the portal
        where: { userId: actorUserId, tenant: { status: 'ACTIVE' } },
        select: { ...PORTAL_PLAYER_SELECT, tenant: { select: PORTAL_ACADEMY_SELECT } },
      });

      if (!player) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'No player profile linked to your account',
        });
      }

      // Compute attendance stats
      const {
        presentCount,
        lateCount,
        absentCount,
        total: totalEligible,
        attendanceRate,
      } = attendanceStats(await countAttendance(tx, [player.id]), player.id);

      // Group info
      const primaryGroup = player.groupMemberships[0]?.group;
      const headCoach = primaryGroup?.coaches[0]?.coachUser;

      const profile: PlayerPortalProfile = {
        playerId: player.id,
        tenantId: player.tenant.id,
        tenantName: player.tenant.name,
        tenantSlug: player.tenant.slug,
        tenantLogoUrl: player.tenant.logoUrl,
        tenantBrandColor: player.tenant.brandColor,
        firstName: player.firstName,
        lastName: player.lastName,
        gender: player.gender,
        dateOfBirth: player.dateOfBirth.toISOString().split('T')[0]!,
        photoUrl: player.photoUrl,
        branchName: primaryGroup?.branch?.name ?? player.enrollments[0]?.branch?.name,
        groupName: primaryGroup?.name,
        headCoachName: headCoach?.name,
        groups: player.groupMemberships.map((gm) => ({
          id: gm.groupId,
          name: gm.group?.name ?? '',
          branchName: gm.group?.branch?.name,
          headCoachName: gm.group?.coaches[0]?.coachUser?.name,
        })),
        status: player.status,
        totalSessionsAttended: presentCount + lateCount,
        attendanceRate,
      };

      // Upcoming sessions (owner request 2026-11-24): the groups' fixed weekly timetable with its one-off changes
      // (cancelled, moved, extra) for the next two weeks, plus any training session staff opened outside it.
      const timetable = await loadPortalTimetable(
        tx,
        player.groupMemberships.map((gm) => gm.groupId),
      );
      const upcomingSessions = portalUpcomingSessions(timetable, portalGroups(player));

      // Recent evaluations (published only, hide private coach notes)
      const evals = await tx.playerEvaluation.findMany({
        ...PORTAL_EVALUATIONS_QUERY,
        where: { ...PORTAL_EVALUATIONS_QUERY.where, playerId: player.id },
      });
      const recentEvaluations = evals.map(toPortalEvaluation);

      return {
        profile,
        upcomingSessions,
        attendanceSummary: {
          totalEligible,
          present: presentCount,
          late: lateCount,
          absent: absentCount,
          attendanceRate,
        },
        recentEvaluations,
      };
    });
  }

  /**
   * Retrieves guardian portal data with all linked children.
   */
  async getGuardianPortalData(actorUserId: string): Promise<GuardianPortalData> {
    return this.prisma.withPortalUserTransaction({ actorUserId }, async (tx) => {
      const guardians = await tx.guardian.findMany({
        // K3: children in a suspended academy are not shown in the portal
        where: { userId: actorUserId, tenant: { status: 'ACTIVE' } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          relationship: true,
          tenant: { select: PORTAL_ACADEMY_SELECT },
          player: { select: { ...PORTAL_PLAYER_SELECT, evaluations: PORTAL_EVALUATIONS_QUERY } },
        },
      });

      if (guardians.length === 0) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'No guardian profile linked to your account',
        });
      }

      const primaryGuardian = guardians[0]!;

      const children: GuardianChildSummary[] = [];
      const attendance = await countAttendance(
        tx,
        guardians.map((g) => g.player.id),
      );
      // Read once for all the children, not child by child.
      const timetable = await loadPortalTimetable(tx, [
        ...new Set(guardians.flatMap((g) => g.player.groupMemberships.map((gm) => gm.groupId))),
      ]);

      for (const g of guardians) {
        const p = g.player;

        const { attendanceRate } = attendanceStats(attendance, p.id);
        const primaryGroup = p.groupMemberships[0]?.group;
        const upcomingSessions = portalUpcomingSessions(timetable, portalGroups(p));

        children.push({
          playerId: p.id,
          tenantId: g.tenant.id,
          tenantName: g.tenant.name,
          tenantSlug: g.tenant.slug,
          tenantLogoUrl: g.tenant.logoUrl,
          tenantBrandColor: g.tenant.brandColor,
          firstName: p.firstName,
          lastName: p.lastName,
          relationship: g.relationship,
          branchName: primaryGroup?.branch?.name ?? p.enrollments[0]?.branch?.name,
          groupName: primaryGroup?.name,
          groups: p.groupMemberships.map((gm) => ({
            id: gm.groupId,
            name: gm.group?.name ?? '',
            branchName: gm.group?.branch?.name,
            headCoachName: gm.group?.coaches[0]?.coachUser?.name,
          })),
          photoUrl: p.photoUrl,
          dateOfBirth: p.dateOfBirth.toISOString().split('T')[0]!,
          attendanceRate,
          latestScore: p.evaluations[0]?.overallScore,
          upcomingSessionsCount: upcomingSessions.filter(
            (u) => u.status !== 'CANCELLED' && u.status !== 'MOVED',
          ).length,
          upcomingSessions,
          recentEvaluations: p.evaluations.map(toPortalEvaluation),
        });
      }

      return {
        guardianId: primaryGuardian.id,
        name: `${primaryGuardian.firstName} ${primaryGuardian.lastName}`,
        phone: primaryGuardian.phone,
        email: primaryGuardian.email,
        children,
      };
    });
  }

  /**
   * Generates a single-use claim token for an enrolled player or guardian.
   */
  async generateClaimToken(
    tenantContext: TenantContext,
    targetType: 'PLAYER' | 'GUARDIAN',
    targetId: string,
  ): Promise<{ claimToken: string; expiresAt: string }> {
    // S9: 10 Crockford base-32 characters (50 bits, no I/L/O/U) instead of 8 hex characters (32 bits). Only the
    // SHA-256 hash is stored; the code itself is shown once to the staff member who hands it over.
    const claimToken = `ACAD-${randomClaimCode(10)}`;
    const claimHash = hashClaimCode(claimToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        if (targetType === 'PLAYER') {
          const player = await tx.player.findUnique({
            where: { tenantId: tenantContext.tenantId, id: targetId },
          });
          if (!player) {
            throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Player not found' });
          }
          await tx.player.update({
            where: { tenantId: tenantContext.tenantId, id: targetId },
            data: { claimToken: claimHash, claimExpiresAt: expiresAt },
          });
        } else {
          const guardian = await tx.guardian.findUnique({
            where: { tenantId: tenantContext.tenantId, id: targetId },
          });
          if (!guardian) {
            throw new NotFoundException({
              code: ErrorCode.NOT_FOUND,
              message: 'Guardian not found',
            });
          }
          await tx.guardian.update({
            where: { tenantId: tenantContext.tenantId, id: targetId },
            data: { claimToken: claimHash, claimExpiresAt: expiresAt },
          });
        }

        return { claimToken, expiresAt: expiresAt.toISOString() };
      },
    );
  }

  /**
   * Redeems a claim code to link the authenticated user to a Player or Guardian profile.
   *
   * redeem_portal_claim (definer function) does the work under the user's actor context: it compares the code's hash,
   * checks expiry and that the academy is ACTIVE, refuses records linked to another account (now guardians too),
   * links, clears the code (single use) and writes the audit entry in the same statement sequence.
   * Attempts are limited per account (S9) so codes cannot be guessed online.
   */
  async redeemClaimToken(
    actorUserId: string,
    claimToken: string,
  ): Promise<{ success: boolean; type: 'PLAYER' | 'GUARDIAN'; entityId: string; message: string }> {
    const attempts = await this.redisService.incrementRateLimit(
      `ratelimit:portal-claim:${actorUserId}`,
      CLAIM_ATTEMPT_WINDOW_SECONDS,
    );
    if (attempts.count > CLAIM_ATTEMPT_LIMIT) {
      throw new BadRequestException({
        code: ErrorCode.RATE_LIMIT_EXCEEDED,
        message: `محاولات كثيرة. حاول مرة أخرى بعد ${Math.ceil(attempts.remainingTime / 60)} دقيقة (Too many attempts. Try again later.)`,
      });
    }

    const claimHash = hashClaimCode(claimToken);
    try {
      const rows = await this.prisma.withPortalUserTransaction(
        { actorUserId },
        (tx) =>
          tx.$queryRaw<
            Array<{
              entity_type: 'PLAYER' | 'GUARDIAN';
              entity_id: string;
              first_name: string;
              last_name: string;
            }>
          >`SELECT entity_type, entity_id::text AS entity_id, first_name, last_name
           FROM public.redeem_portal_claim(${claimHash})`,
      );
      const claimed = singleRow(rows);
      const name = `${claimed.first_name} ${claimed.last_name}`;
      return {
        success: true,
        type: claimed.entity_type,
        entityId: claimed.entity_id,
        message:
          claimed.entity_type === 'PLAYER'
            ? `تم ربط ملف اللاعب (${name}) بحسابك بنجاح`
            : `تم ربط حساب ولي الأمر (${name}) بحسابك بنجاح`,
      };
    } catch (err) {
      const code = databaseFunctionErrorCode(err, [
        'CLAIM_INVALID',
        'CLAIM_ALREADY_LINKED',
        'CLAIM_REQUIRES_ACTIVE_ACCOUNT',
      ] as const);
      if (
        code === 'CLAIM_ALREADY_LINKED' ||
        /players_user_id_key|duplicate key/.test(String((err as Error)?.message))
      ) {
        throw new ConflictException({
          code: ErrorCode.CONFLICT,
          message: 'This profile is already linked to another account',
        });
      }
      if (code === 'CLAIM_REQUIRES_ACTIVE_ACCOUNT') {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'This account cannot claim profiles',
        });
      }
      if (code === 'CLAIM_INVALID') {
        throw new BadRequestException({
          code: ErrorCode.TOKEN_INVALID,
          message: 'رمز المطالبة غير صالح أو منتهي الصلاحية',
        });
      }
      throw err;
    }
  }

  /** The signed-in player's QR membership card; the first visit issues it when the staff have not yet. */
  async getMyPlayerQrCard(actorUserId: string): Promise<PlayerQrCardResponse> {
    const load = () =>
      this.prisma.withPortalUserTransaction({ actorUserId }, (tx) =>
        tx.player.findFirst({
          // K3: no QR card for a suspended academy
          where: { userId: actorUserId, tenant: { status: 'ACTIVE' } },
          include: { tenant: { select: PORTAL_ACADEMY_SELECT } },
        }),
      );
    let player = await load();
    if (player && !player.qrCardCode) {
      await this.issueOwnQrCard(actorUserId, player);
      player = await load();
    }
    if (!player?.qrCardCode) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'No player profile linked to your account',
      });
    }

    return {
      playerId: player.id,
      playerName: `${player.firstName} ${player.lastName}`,
      academyName: player.tenant.name,
      academyLogoUrl: player.tenant.logoUrl,
      academyBrandColor: player.tenant.brandColor,
      membershipNumber:
        player.membershipNumber ||
        `MEM-${new Date().getFullYear()}-${player.id.slice(0, 6).toUpperCase()}`,
      photoUrl: player.photoUrl,
      qrCardCode: player.qrCardCode,
      issuedAt: (player.qrCardIssuedAt ?? player.createdAt).toISOString(),
      isRevoked: Boolean(player.qrCardRevokedAt),
      revokedAt: player.qrCardRevokedAt?.toISOString() ?? null,
    };
  }

  /**
   * Issues the first card of a player who opened their portal before any staff member opened the card. Portal accounts
   * only read players (RLS), so it is written in the academy's own context, and only on the record just found to be
   * this account's. A card issued at the same moment by someone else is kept.
   */
  private async issueOwnQrCard(
    actorUserId: string,
    player: {
      id: string;
      membershipNumber: string | null;
      tenant: { id: string; slug: string };
    },
  ): Promise<void> {
    const tenantId = player.tenant.id;
    const prefix = (player.tenant.slug || 'ACAD').toUpperCase().slice(0, 4);
    const issuedAt = new Date();
    const membershipNumber =
      player.membershipNumber ||
      `${prefix}-${issuedAt.getFullYear()}-${player.id.slice(0, 6).toUpperCase()}`;

    await this.prisma.withTenantTransaction({ tenantId, actorUserId }, async (tx) => {
      const { count } = await tx.player.updateMany({
        where: { id: player.id, tenantId, userId: actorUserId, qrCardCode: null },
        data: {
          membershipNumber,
          qrCardCode: crypto.randomBytes(16).toString('hex'),
          qrCardIssuedAt: issuedAt,
          qrCardRevokedAt: null,
        },
      });
      if (count === 0) return;
      await this.auditService?.logEvent(
        {
          tenantId,
          actorUserId,
          action: 'PLAYER_QR_CARD_ISSUED',
          resourceType: 'Player',
          resourceId: player.id,
          metadata: { membershipNumber, issuedAt: issuedAt.toISOString() },
        },
        tx,
      );
    });
  }

  /**
   * Join request from a PLAYER (for themself) or a GUARDIAN (for a child). Academy owners/coaches apply through
   * AuthService.register instead.
   *
   * Every request belongs to an account (K6, owner decision 2026-11-16):
   *  - signed in (`applicantUserId` set): the request is linked to that account. A player or guardian who already uses
   *    the portal keeps signing in; the new request shows as pending in the portal (GET /portal/my-join-requests).
   *  - not signed in: a new account is created for `contactEmail` with `password`, in the same transaction as the
   *    request (one fails, both roll back). The account is pending: login gating refuses sign-in until the academy
   *    reviews the request. An e-mail that already has an account must sign in first, so nobody can attach requests to
   *    someone else's account.
   *
   * submit_player_join_request (definer function) requires the academy to be ACTIVE, validates the input, refuses
   * requests that could never be approved (second player profile, duplicate pending request), caps pending requests per
   * academy and e-mail, and notifies the academy's managers in the same statement.
   */
  async submitPlayerJoinRequest(
    dto: CreatePlayerJoinRequest,
    applicantUserId?: string,
    ipAddress?: string,
  ): Promise<PlayerJoinRequestItem> {
    // The guardian's optional e-mail (PLAYER request) is not confirmed with a code, its owner is not filling the form:
    // at least its domain must be able to receive mail.
    if (dto.requesterType !== 'GUARDIAN' && dto.guardianEmail) {
      await this.emailCodeService.assertDomainAcceptsMail(dto.guardianEmail, 'guardianEmail');
    }
    if (dto.membershipCode) {
      await this.limitMembershipCodes(rateLimitIpKey(ipAddress));
      if (applicantUserId) await this.limitMembershipCodes(applicantUserId);
    }
    try {
      const created = applicantUserId
        ? await this.submitJoinRequestForSignedInUser(dto, applicantUserId)
        : await this.submitJoinRequestWithNewAccount(dto, ipAddress);
      if (!created.linked) void this.sendJoinRequestReceivedEmail(dto, created.tenant_name);
      return {
        id: created.request_id,
        tenantId: dto.tenantId,
        tenantName: created.tenant_name,
        applicantUserId: created.applicant_user_id,
        requesterType: created.requester_type,
        playerName: dto.playerName.trim(),
        contactEmail: dto.contactEmail.trim().toLowerCase(),
        contactPhone: dto.contactPhone?.trim() || null,
        dateOfBirth: dto.dateOfBirth ?? null,
        guardianName: dto.guardianName?.trim() || null,
        guardianEmail: dto.guardianEmail ?? null,
        status: (created.linked ? 'APPROVED' : 'PENDING_REVIEW') as ApplicationStatus,
        ...(created.linked ? { linkedByCode: true } : {}),
        reviewNotes: null,
        reviewedByUserId: null,
        reviewedAt: null,
        createdAt: new Date(created.created_at).toISOString(),
      };
    } catch (err) {
      throw this.mapJoinRequestError(err);
    }
  }

  private async limitMembershipCodes(who: string): Promise<void> {
    const { count, remainingTime } = await this.redisService.incrementRateLimit(
      `ratelimit:membership-code:${who}`,
      60 * 60,
    );
    if (count > MEMBERSHIP_CODE_LIMIT) {
      throw new HttpException(
        {
          code: ErrorCode.RATE_LIMIT_EXCEEDED,
          message: 'Too many membership codes tried. Please try again later.',
          details: { retryAfterSeconds: remainingTime },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** The record of a registered player when a membership code matches; otherwise a request for the academy to review. */
  private async linkOrSubmit(
    tx: TenantTransactionClient,
    dto: CreatePlayerJoinRequest,
    applicantUserId: string,
  ) {
    const { membershipCode } = dto;
    const linked = membershipCode
      ? await linkByMembershipCode(tx, { ...dto, membershipCode })
      : null;
    if (!linked) return { ...(await this.callSubmitJoinRequest(tx, dto)), linked: false };
    return {
      request_id: linked.playerId,
      tenant_name: linked.tenantName,
      applicant_user_id: applicantUserId,
      requester_type: dto.requesterType,
      created_at: new Date(),
      linked: true,
    };
  }

  /** Signed-in applicant: the request is linked to the current account (the transaction's actor). */
  private submitJoinRequestForSignedInUser(dto: CreatePlayerJoinRequest, applicantUserId: string) {
    return this.prisma.withAuthLookupTransaction({ actorUserId: applicantUserId }, (tx) =>
      this.linkOrSubmit(tx, dto, applicantUserId),
    );
  }

  /** Anonymous applicant: new pending account + request, atomically. */
  private async submitJoinRequestWithNewAccount(dto: CreatePlayerJoinRequest, ipAddress?: string) {
    if (!dto.password) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'A password is required to create the applicant account',
      });
    }

    // Account creation from a public form: at most JOIN_ACCOUNT_LIMIT new accounts per IP and hour.
    const { count } = await this.redisService.incrementRateLimit(
      `ratelimit:join-account:${rateLimitIpKey(ipAddress)}`,
      JOIN_ACCOUNT_WINDOW_SECONDS,
    );
    if (count > JOIN_ACCOUNT_LIMIT) {
      throw new HttpException(
        {
          code: ErrorCode.RATE_LIMIT_EXCEEDED,
          message: 'Too many join requests from this network. Please try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const email = dto.contactEmail.trim().toLowerCase();
    // The new account's e-mail was confirmed with a code (POST /auth/email-code/verify) before submitting.
    this.emailCodeService.assertProof(email, dto.emailProof);
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new ConflictException({
        code: ErrorCode.EMAIL_ALREADY_EXISTS,
        message:
          'An account with this e-mail already exists. Please sign in first, then send the join request.',
      });
    }

    // Account name: the athlete for a PLAYER request, the guardian (the person asking) for a GUARDIAN request.
    const accountName =
      dto.requesterType === 'GUARDIAN' ? (dto.guardianName ?? dto.playerName) : dto.playerName;
    const passwordHash = await this.passwordService.hash(dto.password);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const userId = await insertApplicantAccount(tx, {
          email,
          passwordHash,
          name: accountName,
          phone: dto.contactPhone,
        });
        await this.emailCodeService.markVerifiedInTx(tx, email);
        return this.linkOrSubmit(tx, dto, userId);
      });
    } catch (err) {
      if (isDuplicateEmailError(err)) {
        throw new ConflictException({
          code: ErrorCode.EMAIL_ALREADY_EXISTS,
          message:
            'An account with this e-mail already exists. Please sign in first, then send the join request.',
        });
      }
      throw err;
    }
  }

  /** Confirms the request to the applicant by e-mail; never blocks or fails the submission. */
  private async sendJoinRequestReceivedEmail(
    dto: CreatePlayerJoinRequest,
    academyName: string,
  ): Promise<void> {
    if (!this.emailService) return;
    const brand = await loadAcademyBrand(this.prisma, dto.tenantId);
    const requesterType = dto.requesterType === 'GUARDIAN' ? 'GUARDIAN' : 'PLAYER';
    await this.emailService
      .sendJoinRequestReceived({
        to: dto.contactEmail,
        applicantName:
          requesterType === 'GUARDIAN' ? (dto.guardianName ?? dto.playerName) : dto.playerName,
        playerName: dto.playerName,
        academyName,
        brand,
        requesterType,
      })
      .catch(() => undefined);
  }

  /** Calls submit_player_join_request; the applicant is the transaction's actor (or none). */
  private async callSubmitJoinRequest(tx: TenantTransactionClient, dto: CreatePlayerJoinRequest) {
    const rows = await tx.$queryRaw<
      Array<{
        request_id: string;
        tenant_name: string;
        applicant_user_id: string | null;
        requester_type: JoinRequesterType;
        created_at: Date;
      }>
    >`SELECT request_id::text AS request_id, tenant_name, applicant_user_id::text AS applicant_user_id,
              requester_type, created_at
       FROM public.submit_player_join_request(
         ${dto.tenantId}::uuid, ${dto.playerName}, ${dto.contactEmail}, ${dto.contactPhone ?? null},
         ${dto.dateOfBirth ?? null}::date, ${dto.guardianName ?? null}, ${dto.requesterType},
         ${dto.guardianEmail ?? null}, ${dto.gender ?? null}, ${dto.jerseyNumber ?? null}::integer,
         ${dto.nationalId ?? null}, ${dto.medicalNotes ?? null}
       )`;
    return singleRow(rows);
  }

  /** Maps submit_player_join_request error codes to HTTP errors; anything else is rethrown unchanged. */
  private mapJoinRequestError(err: unknown): unknown {
    const code = databaseFunctionErrorCode(err, JOIN_REQUEST_ERRORS);
    switch (code) {
      case undefined:
        return err;
      case 'ACADEMY_NOT_AVAILABLE':
        return new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Academy not found' });
      case 'TOO_MANY_PENDING_REQUESTS':
        return new BadRequestException({
          code: ErrorCode.RATE_LIMIT_EXCEEDED,
          message: 'There are already several pending requests for this e-mail at this academy',
        });
      case 'APPLICANT_NOT_PERMITTED':
        return new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'This account cannot submit requests',
        });
      case 'PLAYER_PROFILE_EXISTS':
        return new ConflictException({
          code: ErrorCode.CONFLICT,
          message:
            'This account already has a player profile. To register a child, choose "I am the guardian".',
        });
      case 'DUPLICATE_PENDING_REQUEST':
        return new ConflictException({
          code: ErrorCode.CONFLICT,
          message: 'You already have a pending request for this player at this academy',
        });
      default:
        return new BadRequestException({
          code: ErrorCode.VALIDATION_FAILED,
          message: `Invalid request: ${code}`,
        });
    }
  }

  /**
   * The signed-in user's own join requests, newest first. RLS player_registration_requests_applicant shows only rows
   * whose applicant is the current actor, so no other applicant's request can appear.
   */
  async listMyJoinRequests(actorUserId: string): Promise<PlayerJoinRequestItem[]> {
    return this.prisma.withAuthLookupTransaction({ actorUserId }, async (tx) => {
      const requests = await tx.playerRegistrationRequest.findMany({
        where: { applicantUserId: actorUserId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      // Academy names through the public directory (the applicant cannot read tenants directly). An academy that is no
      // longer active is not listed there, so its name is left out.
      const academies = await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT id::text AS id, name FROM public.list_public_academies()`;
      const academyNames = new Map(academies.map((a) => [a.id, a.name]));
      return requests.map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        tenantName: academyNames.get(r.tenantId),
        applicantUserId: r.applicantUserId,
        requesterType: r.requesterType,
        playerName: r.playerName,
        contactEmail: r.contactEmail,
        contactPhone: r.contactPhone,
        dateOfBirth: r.dateOfBirth ? r.dateOfBirth.toISOString().split('T')[0] : null,
        guardianName: r.guardianName,
        status: r.status as ApplicationStatus,
        reviewNotes: r.reviewNotes,
        reviewedByUserId: null,
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  /**
   * Active academies for the public join-request form: id, name and slug only (list_public_academies).
   */
  async listPublicAcademies(): Promise<Array<{ id: string; name: string; slug: string }>> {
    return this.prisma.$queryRaw<Array<{ id: string; name: string; slug: string }>>`
      SELECT id::text AS id, name, slug FROM public.list_public_academies()`;
  }
}

/** Days of timetable shown as "upcoming" in the player portal. */
const PORTAL_UPCOMING_DAYS = 14;

type AttendanceCount = { playerId: string; status: string; _count: { _all: number } };

/** How many records of each status these players have (counted by the database, never loaded). */
async function countAttendance(
  tx: TenantTransactionClient,
  playerIds: string[],
): Promise<AttendanceCount[]> {
  const counts = await tx.attendanceRecord.groupBy({
    by: ['playerId', 'status'],
    where: { playerId: { in: playerIds } },
    _count: { _all: true },
  });
  return counts;
}

/** One player's attendance figures. The rate is over the marked records (present, late, absent, excused). */
function attendanceStats(counts: AttendanceCount[], playerId: string) {
  const of = (status: string) =>
    counts.find((c) => c.playerId === playerId && c.status === status)?._count._all ?? 0;
  const presentCount = of('PRESENT');
  const lateCount = of('LATE');
  const absentCount = of('ABSENT');
  const excusedCount = of('EXCUSED');
  const total = presentCount + lateCount + absentCount + excusedCount;
  return {
    presentCount,
    lateCount,
    absentCount,
    excusedCount,
    total,
    attendanceRate: total > 0 ? Number((((presentCount + lateCount) / total) * 100).toFixed(1)) : 0,
  };
}

/**
 * The next sessions of the player's groups: the weekly timetable with its changes (a cancelled or moved session is
 * listed with its status so the player sees it), plus training sessions staff opened outside the timetable. Read under
 * the portal policies (training_schedules / schedule_exceptions of the user's own groups).
 */
async function loadPortalTimetable(tx: TenantTransactionClient, groupIds: string[]) {
  const from = todayInCairo();
  const to = addDays(from, PORTAL_UPCOMING_DAYS - 1);
  if (groupIds.length === 0) return { from, to, slots: [], changes: [], opened: [] };
  const range = { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) };
  const [slots, changes, opened] = await Promise.all([
    tx.trainingSchedule.findMany({
      where: { groupId: { in: groupIds } },
      select: WEEKLY_SLOT_SELECT,
    }),
    tx.scheduleException.findMany({
      where: { groupId: { in: groupIds }, OR: [{ originalDate: range }, { sessionDate: range }] },
      select: TIMETABLE_CHANGE_SELECT,
    }),
    tx.attendanceSession.findMany({
      where: {
        groupId: { in: groupIds },
        sessionDate: { gte: range.gte },
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
      },
      select: {
        id: true,
        groupId: true,
        groupName: true,
        sessionDate: true,
        startTime: true,
        endTime: true,
      },
      orderBy: [{ sessionDate: 'asc' }, { startTime: 'asc' }],
      take: 20 * groupIds.length,
    }),
  ]);
  return { from, to, slots, changes, opened };
}

interface PortalGroup {
  id: string;
  name: string;
  branchName?: string;
}

function portalGroups(player: {
  groupMemberships: Array<{
    groupId: string;
    group: { name: string; branch: { name: string } | null } | null;
  }>;
}): PortalGroup[] {
  return player.groupMemberships.map((gm) => ({
    id: gm.groupId,
    name: gm.group?.name ?? '',
    branchName: gm.group?.branch?.name,
  }));
}

function portalUpcomingSessions(
  { from, to, slots, changes, opened }: Awaited<ReturnType<typeof loadPortalTimetable>>,
  groups: PortalGroup[],
) {
  const day = (d: Date | null) => (d ? formatDay(d.getTime()) : null);

  const items: Array<{
    id: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    groupName: string;
    branchName?: string;
    status: GroupOccurrenceStatus;
    note: string | null;
  }> = [];
  for (const group of groups) {
    const occurrences = buildGroupCalendar(
      slots
        .filter((s) => s.groupId === group.id)
        .map((s) => ({ ...s, status: s.status as 'ACTIVE' | 'INACTIVE' })),
      changes
        .filter((c) => c.groupId === group.id)
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          scheduleId: c.scheduleId,
          originalDate: day(c.originalDate),
          sessionDate: day(c.sessionDate),
          startTime: c.startTime,
          endTime: c.endTime,
          location: c.location,
          reason: c.reason,
        })),
      from,
      to,
    );
    for (const o of occurrences) {
      items.push({
        id: o.exceptionId ?? `${o.scheduleId}:${o.date}`,
        sessionDate: o.date,
        startTime: o.startTime,
        endTime: o.endTime,
        groupName: group.name,
        branchName: group.branchName,
        status: o.status,
        note: o.movedTo
          ? `${o.movedTo.date} ${o.movedTo.startTime}-${o.movedTo.endTime}`
          : o.reason,
      });
    }
  }
  // Sessions staff opened that the timetable does not already list.
  const own = opened.filter((s) => groups.some((g) => g.id === s.groupId)).slice(0, 20);
  for (const s of own) {
    const date = formatDay(s.sessionDate.getTime());
    const listed = items.some(
      (i) =>
        i.sessionDate === date &&
        i.startTime === s.startTime &&
        groups.find((g) => g.id === s.groupId)?.name === i.groupName,
    );
    if (listed) continue;
    const group = groups.find((g) => g.id === s.groupId);
    items.push({
      id: s.id,
      sessionDate: date,
      startTime: s.startTime,
      endTime: s.endTime,
      groupName: group?.name ?? s.groupName ?? '',
      branchName: group?.branchName,
      status: 'EXTRA',
      note: null,
    });
  }
  return items
    .sort(
      (a, b) =>
        a.sessionDate.localeCompare(b.sessionDate) || a.startTime.localeCompare(b.startTime),
    )
    .slice(0, 12);
}
