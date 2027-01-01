import { resumeRenewal } from '../finance/subscription-renewal';
import { EmailService } from '../email/email.service';
import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ACADEMY_BRAND_SELECT, type AcademyBrand } from '../../common/academy-brand';
import { databaseFunctionErrorCode } from '../../common/db-function-error';
import { assertCoachCanSee, coachPlayerWhere, isCoachContext } from '../../common/coach-scope';
import type { Prisma } from '@prisma/client';
import type { TenantTransactionClient } from '@academy/database';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { PlayerAccountsService } from './player-accounts.service';
import { withProvisionErrors } from '../auth/provisioned-account';
import {
  assertMaySetSensitiveFieldsOnUpdate,
  buildPlayerSearchConditions,
  canEditPlayers,
  canViewSensitivePlayerData,
  duplicateNationalIdError,
  isNationalIdUniqueViolation,
} from './player-sensitive-data';
import {
  ErrorCode,
  type CreatePlayerRequest,
  type PlayerDetails,
  type PlayerSummary,
  type TenantContext,
  type UpdatePlayerRequest,
  type PlayerStatus,
  type PlayerGender,
  type GuardianRelationship,
  type PlayerQrCardResponse,
  type RotatePlayerQrCardRequest,
  type RevokePlayerQrCardRequest,
  type PlayerJoinRequestItem,
  type ReviewPlayerJoinRequest,
  type ApplicationStatus,
  type PlayerDeletionImpact,
  type PlayerDeletionResponse,
} from '@academy/shared';
import { NotificationsService } from '../notifications/notifications.service';

/** Error codes of link_join_request_account that the review maps to HTTP errors. */
const ACCOUNT_LINK_ERRORS = [
  'LINK_CONTEXT_REQUIRED',
  'LINK_NOT_PERMITTED',
  'REQUEST_NOT_LINKABLE',
  'RECORD_NOT_FOUND',
  'RECORD_ALREADY_LINKED',
  'PLAYER_PROFILE_EXISTS',
] as const;

@Injectable()
export class PlayersService {
  private readonly logger = new Logger(PlayersService.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(NotificationsService) private readonly notificationsService: NotificationsService,
    @Optional() @Inject(EmailService) private readonly emailService?: EmailService,
    @Optional()
    @Inject(PasswordService)
    private readonly passwordService: PasswordService = new PasswordService(),
    @Optional() @Inject(PlayerAccountsService) private readonly accounts?: PlayerAccountsService,
  ) {}

  /**
   * Lists players in the tenant with search, filtering, and pagination.
   */
  async listPlayers(
    tenantContext: TenantContext,
    options?: {
      search?: string;
      branchId?: string;
      status?: PlayerStatus;
      page?: number;
      limit?: number;
      withGroups?: boolean;
    },
  ): Promise<{
    items: PlayerSummary[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = Math.max(1, options?.page || 1);
    const limit = Math.min(100, Math.max(1, options?.limit || 20));
    const skip = (page - 1) * limit;

    const effectiveBranchId = tenantContext.branchId || options?.branchId;
    // F22: national ID is neither returned nor searchable without players.sensitive.read
    const canViewSensitive = canViewSensitivePlayerData(tenantContext);
    const canSeeCodes = Boolean(options?.withGroups) && canEditPlayers(tenantContext);

    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const whereClause: Prisma.PlayerWhereInput = {
          tenantId: tenantContext.tenantId,
          ...(isCoachContext(tenantContext) ? coachPlayerWhere(tenantContext.actorUserId) : {}),
        };

        if (options?.status) {
          whereClause.status = options.status;
        }

        if (effectiveBranchId) {
          whereClause.enrollments = {
            some: {
              branchId: effectiveBranchId,
              status: 'ACTIVE',
            },
          };
        }

        if (options?.search) {
          const term = options.search.trim();
          whereClause.OR = buildPlayerSearchConditions(term, canViewSensitive);
        }

        const [total, players] = await Promise.all([
          tx.player.count({ where: whereClause }),
          tx.player.findMany({
            where: whereClause,
            select: {
              id: true,
              tenantId: true,
              firstName: true,
              lastName: true,
              gender: true,
              dateOfBirth: true,
              nationalId: canViewSensitive,
              photoUrl: true,
              emergencyContactName: true,
              emergencyContactPhone: true,
              jerseyNumber: true,
              membershipNumber: canSeeCodes,
              status: true,
              createdAt: true,
              updatedAt: true,
              guardians: {
                where: { isPrimary: true },
                take: 1,
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  relationship: true,
                  phone: true,
                  email: true,
                  isPrimary: true,
                },
              },
              enrollments: {
                where: { status: 'ACTIVE' },
                select: {
                  branch: {
                    select: {
                      id: true,
                      name: true,
                      code: true,
                    },
                  },
                },
                take: 1,
                orderBy: { startDate: 'desc' },
              },
            },
            skip,
            take: limit,
            // The id last: players of the same name keep their place, so no page repeats or misses one.
            orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
          }),
        ]);

        const groupNames = new Map<string, string[]>();
        if (options?.withGroups && players.length > 0) {
          const memberships = await tx.groupMember.findMany({
            where: {
              tenantId: tenantContext.tenantId,
              status: 'ACTIVE',
              playerId: { in: players.map((p) => p.id) },
            },
            select: { playerId: true, group: { select: { name: true } } },
          });
          for (const m of memberships) {
            groupNames.set(m.playerId, [...(groupNames.get(m.playerId) ?? []), m.group.name]);
          }
        }

        const items: PlayerSummary[] = players.map((p) => {
          const primaryGuardian = p.guardians[0] || null;
          const activeEnrollment = p.enrollments[0] || null;

          return {
            id: p.id,
            tenantId: p.tenantId,
            firstName: p.firstName,
            lastName: p.lastName,
            gender: p.gender as PlayerGender,
            dateOfBirth: p.dateOfBirth.toISOString().slice(0, 10),
            nationalId: canViewSensitive ? p.nationalId : null,
            photoUrl: p.photoUrl,
            emergencyContactName: p.emergencyContactName,
            emergencyContactPhone: p.emergencyContactPhone,
            jerseyNumber: p.jerseyNumber,
            status: p.status as PlayerStatus,
            currentBranch: activeEnrollment
              ? {
                  id: activeEnrollment.branch.id,
                  name: activeEnrollment.branch.name,
                  code: activeEnrollment.branch.code,
                }
              : null,
            primaryGuardian: primaryGuardian
              ? {
                  id: primaryGuardian.id,
                  firstName: primaryGuardian.firstName,
                  lastName: primaryGuardian.lastName,
                  relationship: primaryGuardian.relationship as GuardianRelationship,
                  phone: primaryGuardian.phone,
                  email: primaryGuardian.email,
                  isPrimary: primaryGuardian.isPrimary,
                }
              : null,
            ...(canSeeCodes ? { membershipNumber: p.membershipNumber } : {}),
            ...(options?.withGroups ? { groupNames: groupNames.get(p.id) ?? [] } : {}),
            createdAt: p.createdAt.toISOString(),
            updatedAt: p.updatedAt.toISOString(),
          };
        });

        return {
          items,
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        };
      },
    );
  }

  /**
   * Retrieves full player details by ID including guardians and enrollment history.
   */
  async getPlayerById(tenantContext: TenantContext, playerId: string): Promise<PlayerDetails> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const p = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            guardians: {
              orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
            },
            enrollments: {
              include: {
                branch: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                  },
                },
              },
              orderBy: { startDate: 'desc' },
            },
          },
        });

        if (!p) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }
        if (isCoachContext(tenantContext)) {
          const visible = await tx.player.count({
            where: {
              tenantId: tenantContext.tenantId,
              id: playerId,
              ...coachPlayerWhere(tenantContext.actorUserId),
            },
          });
          assertCoachCanSee(tenantContext, visible > 0, 'Player');
        }

        if (tenantContext.branchId) {
          const hasActiveBranchEnrollment = p.enrollments.some(
            (e) => e.branchId === tenantContext.branchId && e.status === 'ACTIVE',
          );
          if (!hasActiveBranchEnrollment) {
            throw new ForbiddenException({
              code: ErrorCode.FORBIDDEN,
              message: 'Access restricted: player is not actively enrolled in your assigned branch',
            });
          }
        }

        const canViewSensitive = canViewSensitivePlayerData(tenantContext);

        const primaryGuardian = p.guardians.find((g) => g.isPrimary) || p.guardians[0] || null;
        const activeEnrollment = p.enrollments.find((e) => e.status === 'ACTIVE') || null;

        return {
          id: p.id,
          tenantId: p.tenantId,
          firstName: p.firstName,
          lastName: p.lastName,
          gender: p.gender as PlayerGender,
          dateOfBirth: p.dateOfBirth.toISOString().slice(0, 10),
          nationalId: canViewSensitive ? p.nationalId : null,
          photoUrl: p.photoUrl,
          emergencyContactName: p.emergencyContactName,
          emergencyContactPhone: p.emergencyContactPhone,
          jerseyNumber: p.jerseyNumber,
          medicalNotes: canViewSensitive ? p.medicalNotes : null,
          hasAccount: p.userId !== null,
          ...(canEditPlayers(tenantContext) ? { membershipNumber: p.membershipNumber } : {}),
          status: p.status as PlayerStatus,
          currentBranch: activeEnrollment
            ? {
                id: activeEnrollment.branch.id,
                name: activeEnrollment.branch.name,
                code: activeEnrollment.branch.code,
              }
            : null,
          primaryGuardian: primaryGuardian
            ? {
                id: primaryGuardian.id,
                firstName: primaryGuardian.firstName,
                lastName: primaryGuardian.lastName,
                relationship: primaryGuardian.relationship as GuardianRelationship,
                phone: primaryGuardian.phone,
                email: primaryGuardian.email,
                isPrimary: primaryGuardian.isPrimary,
              }
            : null,
          guardians: p.guardians.map((g) => ({
            id: g.id,
            firstName: g.firstName,
            lastName: g.lastName,
            relationship: g.relationship as GuardianRelationship,
            phone: g.phone,
            email: g.email,
            isPrimary: g.isPrimary,
            hasAccount: g.userId !== null,
          })),
          enrollments: p.enrollments.map((e) => ({
            id: e.id,
            branchId: e.branchId,
            branch: {
              id: e.branch.id,
              name: e.branch.name,
              code: e.branch.code,
            },
            sport: e.sport,
            status: e.status,
            startDate: e.startDate.toISOString().slice(0, 10),
            endDate: e.endDate ? e.endDate.toISOString().slice(0, 10) : null,
            notes: e.notes,
            createdAt: e.createdAt.toISOString(),
          })),
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        };
      },
    );
  }

  /**
   * Registers a new player with primary guardian and initial branch enrollment.
   */
  async createPlayer(
    tenantContext: TenantContext,
    dto: CreatePlayerRequest,
  ): Promise<PlayerDetails> {
    if (tenantContext.branchId && tenantContext.branchId !== dto.initialBranchId) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Cannot enroll player outside your assigned branch',
      });
    }

    // Optional sign-in accounts (owner decision 2026-11-28), hashed before the transaction (argon2 is slow).
    if (
      dto.playerAccount &&
      dto.guardianAccount &&
      dto.playerAccount.email.trim().toLowerCase() ===
        dto.guardianAccount.email.trim().toLowerCase()
    ) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'The player and the guardian need different e-mail addresses',
      });
    }
    const playerAccountHash = dto.playerAccount
      ? await this.passwordService.hash(dto.playerAccount.password)
      : null;
    const guardianAccountHash = dto.guardianAccount
      ? await this.passwordService.hash(dto.guardianAccount.password)
      : null;

    let academy: (AcademyBrand & { name: string }) | null = null;
    const details = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        // Validate branch exists and is active
        const branch = await tx.branch.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: dto.initialBranchId,
            },
          },
        });

        if (!branch || branch.status !== 'ACTIVE') {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Specified branch not found or inactive',
          });
        }

        // Branch capacity enforcement
        if (branch.capacity !== null && branch.capacity !== undefined) {
          const activeCount = await tx.playerEnrollment.count({
            where: {
              tenantId: tenantContext.tenantId,
              branchId: branch.id,
              status: 'ACTIVE',
            },
          });
          if (activeCount >= branch.capacity) {
            throw new BadRequestException({
              code: ErrorCode.VALIDATION_FAILED,
              message: 'بلغ الفرع طاقته الاستيعابية القصوى (Branch has reached maximum capacity)',
            });
          }
        }

        // Sensitive data check
        const hasSensitivePerm = canViewSensitivePlayerData(tenantContext);
        if (dto.medicalNotes && !hasSensitivePerm) {
          throw new ForbiddenException({
            code: ErrorCode.FORBIDDEN,
            message: 'You do not have permission to record sensitive medical notes',
          });
        }

        // Check national ID collision within tenant if provided
        if (dto.nationalId) {
          const existingNationalId = await tx.player.findFirst({
            where: {
              tenantId: tenantContext.tenantId,
              nationalId: dto.nationalId.trim(),
            },
          });
          if (existingNationalId) {
            // F23: specific message only for actors allowed to read national IDs
            throw duplicateNationalIdError(hasSensitivePerm);
          }
        }

        // Determine date of birth from dateOfBirth or birthYear (supports birth year only format)
        const birthDateStr = dto.dateOfBirth
          ? dto.dateOfBirth.includes('-')
            ? dto.dateOfBirth
            : `${dto.dateOfBirth}-01-01`
          : dto.birthYear
            ? `${dto.birthYear}-01-01`
            : '2015-01-01';

        // The jersey number has its own column (2026-11-25); it used to be stored as the membership number.
        const membershipNumber = dto.membershipNumber?.trim() || undefined; // the database gives one

        // 1. Create player
        const player = await tx.player
          .create({
            data: {
              tenantId: tenantContext.tenantId,
              firstName: dto.firstName.trim(),
              lastName: dto.lastName.trim(),
              gender: dto.gender,
              dateOfBirth: new Date(birthDateStr),
              membershipNumber,
              nationalId: dto.nationalId?.trim() || null,
              photoUrl: dto.photoUrl?.trim() || null,
              emergencyContactName: dto.emergencyContactName.trim(),
              emergencyContactPhone: dto.emergencyContactPhone.trim(),
              medicalNotes: dto.medicalNotes?.trim() || null,
              jerseyNumber: dto.jerseyNumber ?? null,
              status: 'ACTIVE',
            },
          })
          .catch((err: unknown) => {
            // F23: a concurrent insert can pass the pre-check; never leak the constraint.
            if (isNationalIdUniqueViolation(err)) throw duplicateNationalIdError(hasSensitivePerm);
            throw err;
          });

        // 2. Create primary guardian
        const guardian = await tx.guardian.create({
          data: {
            tenantId: tenantContext.tenantId,
            playerId: player.id,
            firstName: dto.primaryGuardian.firstName.trim(),
            lastName: dto.primaryGuardian.lastName.trim(),
            relationship: dto.primaryGuardian.relationship,
            phone: dto.primaryGuardian.phone.trim(),
            // A guardian given a sign-in account keeps that address as their contact e-mail too.
            email:
              dto.primaryGuardian.email?.trim() ||
              dto.guardianAccount?.email.trim().toLowerCase() ||
              null,
            isPrimary: true,
          },
        });

        // 2b. Sign-in accounts linked to the player and guardian records. tenant_provision_account re-checks the creator
        // (an active OWNER or MANAGER) and refuses an address that already has an account, which undoes the whole
        // registration (409).
        const provisionLinkedAccount = async (
          account: { email: string },
          name: string,
          phone: string | null,
          passwordHash: string,
          link: { playerId: string | null; guardianId: string | null },
        ) =>
          withProvisionErrors(async () => {
            await tx.$queryRaw`
              SELECT public.tenant_provision_account(
                ${account.email.trim().toLowerCase()}, ${name}, ${phone}, ${passwordHash}, NULL,
                NULL::uuid, ${link.playerId}::uuid, ${link.guardianId}::uuid
              )::text AS id`;
          });
        if (dto.playerAccount && playerAccountHash) {
          await provisionLinkedAccount(
            dto.playerAccount,
            `${player.firstName} ${player.lastName}`.trim(),
            null,
            playerAccountHash,
            { playerId: player.id, guardianId: null },
          );
        }
        if (dto.guardianAccount && guardianAccountHash) {
          await provisionLinkedAccount(
            dto.guardianAccount,
            `${guardian.firstName} ${guardian.lastName}`.trim(),
            guardian.phone,
            guardianAccountHash,
            { playerId: null, guardianId: guardian.id },
          );
        }

        // 3. Create initial enrollment
        const enrollment = await tx.playerEnrollment.create({
          data: {
            tenantId: tenantContext.tenantId,
            playerId: player.id,
            branchId: branch.id,
            sport: dto.sport,
            status: 'ACTIVE',
            // F21: honour the requested start date (validated YYYY-MM-DD); default today as before
            startDate: dto.initialEnrollmentStartDate
              ? new Date(dto.initialEnrollmentStartDate)
              : new Date(),
          },
          include: {
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'PLAYER_REGISTER',
            resourceType: 'Player',
            resourceId: player.id,
            metadata: {
              playerName: `${player.firstName} ${player.lastName}`,
              branchId: branch.id,
              branchName: branch.name,
              guardianName: `${guardian.firstName} ${guardian.lastName}`,
            },
          },
          tx,
        );

        // The academy name is needed only by the e-mails below.
        const needsAcademyName =
          this.emailService &&
          (dto.primaryGuardian?.email || dto.playerAccount || dto.guardianAccount);
        const tenant = needsAcademyName
          ? await tx.tenant.findUnique({
              where: { id: tenantContext.tenantId },
              select: ACADEMY_BRAND_SELECT,
            })
          : null;
        academy = tenant;

        return {
          id: player.id,
          tenantId: player.tenantId,
          firstName: player.firstName,
          lastName: player.lastName,
          gender: player.gender as PlayerGender,
          dateOfBirth: player.dateOfBirth.toISOString().slice(0, 10),
          nationalId: hasSensitivePerm ? player.nationalId : null,
          photoUrl: player.photoUrl,
          emergencyContactName: player.emergencyContactName,
          emergencyContactPhone: player.emergencyContactPhone,
          jerseyNumber: player.jerseyNumber,
          medicalNotes: hasSensitivePerm ? player.medicalNotes : null,
          status: player.status as PlayerStatus,
          currentBranch: {
            id: branch.id,
            name: branch.name,
            code: branch.code,
          },
          primaryGuardian: {
            id: guardian.id,
            firstName: guardian.firstName,
            lastName: guardian.lastName,
            relationship: guardian.relationship as GuardianRelationship,
            phone: guardian.phone,
            email: guardian.email,
            isPrimary: guardian.isPrimary,
          },
          guardians: [
            {
              id: guardian.id,
              firstName: guardian.firstName,
              lastName: guardian.lastName,
              relationship: guardian.relationship as GuardianRelationship,
              phone: guardian.phone,
              email: guardian.email,
              isPrimary: guardian.isPrimary,
            },
          ],
          enrollments: [
            {
              id: enrollment.id,
              branchId: enrollment.branchId,
              branch: {
                id: enrollment.branch.id,
                name: enrollment.branch.name,
                code: enrollment.branch.code,
              },
              sport: enrollment.sport,
              status: enrollment.status,
              startDate: enrollment.startDate.toISOString().slice(0, 10),
              endDate: null,
              notes: enrollment.notes,
              createdAt: enrollment.createdAt.toISOString(),
            },
          ],
          createdAt: player.createdAt.toISOString(),
          updatedAt: player.updatedAt.toISOString(),
        };
      },
    );

    // After commit, so an e-mail server that answers slowly holds no database connection: the welcome message, then the
    // sign-in details of the new accounts. A delivery failure never undoes the registration.
    const sendWelcome = (email: string) =>
      this.emailService
        ?.sendPlayerEnrollmentWelcome({
          to: email.trim(),
          guardianName:
            `${details.primaryGuardian?.firstName ?? ''} ${details.primaryGuardian?.lastName ?? ''}`.trim(),
          playerName: `${details.firstName} ${details.lastName}`.trim(),
          academyName: academy?.name || 'Sportexus Academy',
          brand: academy,
          branchName: details.currentBranch?.name,
          sport: dto.sport,
        })
        .catch((err: unknown) =>
          this.logger.warn(
            `Failed to dispatch welcome enrollment email: ${(err as Error)?.message}`,
          ),
        );
    if (dto.primaryGuardian?.email) await sendWelcome(dto.primaryGuardian.email);
    const sendCredentials = (
      account: { email: string; password: string },
      name: string,
      role: string,
    ) =>
      this.emailService
        ?.sendAccountCreated({
          to: account.email,
          name,
          password: account.password,
          role,
          academyName: academy?.name,
          brand: academy,
        })
        .catch((err: unknown) =>
          this.logger.warn(
            `Failed to e-mail the new account's sign-in details: ${(err as Error)?.message}`,
          ),
        );
    if (dto.playerAccount) {
      await sendCredentials(
        dto.playerAccount,
        `${details.firstName} ${details.lastName}`.trim(),
        'PLAYER',
      );
    }
    if (dto.guardianAccount && details.primaryGuardian) {
      await sendCredentials(
        dto.guardianAccount,
        `${details.primaryGuardian.firstName} ${details.primaryGuardian.lastName}`.trim(),
        'GUARDIAN',
      );
    }
    return details;
  }

  /**
   * Sets the primary guardian's name and/or phone (creates the guardian record when the player has none). The name is
   * split into first and last name as on the enrollment form.
   */
  private async updatePrimaryGuardian(
    tx: TenantTransactionClient,
    tenantId: string,
    playerId: string,
    dto: { guardianName?: string; guardianPhone?: string },
  ): Promise<void> {
    const name = dto.guardianName?.trim();
    const parts = name ? name.split(/\s+/) : [];
    const nameData = name
      ? { firstName: parts[0] ?? name, lastName: parts.slice(1).join(' ') || '-' }
      : {};
    const phoneData = dto.guardianPhone ? { phone: dto.guardianPhone.trim() } : {};
    const primary = await tx.guardian.findFirst({
      where: { tenantId, playerId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    if (primary) {
      await tx.guardian.update({
        where: { tenantId_id: { tenantId, id: primary.id } },
        data: { ...nameData, ...phoneData },
      });
    } else if (name && dto.guardianPhone) {
      await tx.guardian.create({
        data: {
          tenantId,
          playerId,
          firstName: nameData.firstName ?? name,
          lastName: nameData.lastName ?? '-',
          phone: dto.guardianPhone.trim(),
          relationship: 'FATHER',
          isPrimary: true,
        },
      });
    }
  }

  /**
   * Updates player personal info, the primary guardian (name and phone, also the emergency contact), or status.
   */
  async updatePlayer(
    tenantContext: TenantContext,
    playerId: string,
    dto: UpdatePlayerRequest,
  ): Promise<PlayerSummary> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const existing = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            enrollments: {
              where: { status: 'ACTIVE' },
              take: 1,
            },
          },
        });

        if (!existing) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }

        if (tenantContext.branchId) {
          const inBranch = existing.enrollments.some((e) => e.branchId === tenantContext.branchId);
          if (!inBranch) {
            throw new ForbiddenException({
              code: ErrorCode.FORBIDDEN,
              message: 'Cannot update player outside your assigned branch',
            });
          }
        }

        const hasSensitivePerm = canViewSensitivePlayerData(tenantContext);

        // F24: actors without players.sensitive.read may not change national ID or medical notes.
        // Checked before any lookup so neither the stored value nor a duplicate can be probed.
        assertMaySetSensitiveFieldsOnUpdate(dto, hasSensitivePerm);

        if (dto.nationalId && dto.nationalId.trim() !== (existing.nationalId || '')) {
          const collision = await tx.player.findFirst({
            where: {
              tenantId: tenantContext.tenantId,
              nationalId: dto.nationalId.trim(),
              NOT: { id: playerId },
            },
          });
          if (collision) {
            throw duplicateNationalIdError(hasSensitivePerm);
          }
        }

        const updateData: Prisma.PlayerUpdateInput = {};
        if (dto.firstName !== undefined) updateData.firstName = dto.firstName.trim();
        if (dto.lastName !== undefined) updateData.lastName = dto.lastName.trim();
        if (dto.gender !== undefined) updateData.gender = dto.gender;
        if (dto.dateOfBirth !== undefined) updateData.dateOfBirth = new Date(dto.dateOfBirth);
        if (dto.nationalId !== undefined) updateData.nationalId = dto.nationalId?.trim() || null;
        if (dto.photoUrl !== undefined) updateData.photoUrl = dto.photoUrl?.trim() || null;
        if (dto.emergencyContactName !== undefined) {
          updateData.emergencyContactName = dto.emergencyContactName.trim();
        }
        if (dto.emergencyContactPhone !== undefined) {
          updateData.emergencyContactPhone = dto.emergencyContactPhone.trim();
        }
        if (dto.medicalNotes !== undefined) {
          updateData.medicalNotes = dto.medicalNotes?.trim() || null;
        }
        if (dto.status !== undefined) updateData.status = dto.status;
        if (dto.jerseyNumber !== undefined) updateData.jerseyNumber = dto.jerseyNumber;
        if (dto.dateOfBirth === undefined && dto.birthYear) {
          updateData.dateOfBirth = new Date(`${dto.birthYear}-01-01`);
        }
        // The primary guardian's name and phone are the player's emergency contact too (owner decision 2026-11-25).
        if (dto.guardianName !== undefined)
          updateData.emergencyContactName = dto.guardianName.trim();
        if (dto.guardianPhone !== undefined)
          updateData.emergencyContactPhone = dto.guardianPhone.trim();
        if (dto.guardianName !== undefined || dto.guardianPhone !== undefined) {
          await this.updatePrimaryGuardian(tx, tenantContext.tenantId, playerId, dto);
        }

        // Coming back after being stopped: the time away is not charged (subscriptions renew by themselves, 2026-12-30).
        if (dto.status === 'ACTIVE' && existing.status !== 'ACTIVE') {
          await resumeRenewal(tx, tenantContext.tenantId, playerId);
        }

        const updated = await tx.player
          .update({
            where: {
              tenantId_id: {
                tenantId: tenantContext.tenantId,
                id: playerId,
              },
            },
            data: updateData,
            include: {
              guardians: {
                where: { isPrimary: true },
                take: 1,
              },
              enrollments: {
                where: { status: 'ACTIVE' },
                include: {
                  branch: {
                    select: {
                      id: true,
                      name: true,
                      code: true,
                    },
                  },
                },
                take: 1,
              },
            },
          })
          .catch((err: unknown) => {
            // F23: concurrent duplicate — same response as the pre-check, never the raw constraint.
            if (isNationalIdUniqueViolation(err)) throw duplicateNationalIdError(hasSensitivePerm);
            throw err;
          });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'PLAYER_UPDATE',
            resourceType: 'Player',
            resourceId: updated.id,
            metadata: {
              changedFields: Object.keys(updateData),
            },
          },
          tx,
        );

        const canViewSensitive = canViewSensitivePlayerData(tenantContext);
        const primaryGuardian = updated.guardians[0] || null;
        const activeEnrollment = updated.enrollments[0] || null;

        return {
          id: updated.id,
          tenantId: updated.tenantId,
          firstName: updated.firstName,
          lastName: updated.lastName,
          gender: updated.gender as PlayerGender,
          dateOfBirth: updated.dateOfBirth.toISOString().slice(0, 10),
          nationalId: canViewSensitive ? updated.nationalId : null,
          photoUrl: updated.photoUrl,
          emergencyContactName: updated.emergencyContactName,
          emergencyContactPhone: updated.emergencyContactPhone,
          jerseyNumber: updated.jerseyNumber,
          status: updated.status as PlayerStatus,
          currentBranch: activeEnrollment
            ? {
                id: activeEnrollment.branch.id,
                name: activeEnrollment.branch.name,
                code: activeEnrollment.branch.code,
              }
            : null,
          primaryGuardian: primaryGuardian
            ? {
                id: primaryGuardian.id,
                firstName: primaryGuardian.firstName,
                lastName: primaryGuardian.lastName,
                relationship: primaryGuardian.relationship as GuardianRelationship,
                phone: primaryGuardian.phone,
                email: primaryGuardian.email,
                isPrimary: primaryGuardian.isPrimary,
              }
            : null,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        };
      },
    );
  }

  /**
   * Retrieves player QR membership card data. Issues default credentials if not generated yet.
   */
  async getPlayerQrCard(
    tenantContext: TenantContext,
    playerId: string,
  ): Promise<PlayerQrCardResponse> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            tenant: { select: { id: true, slug: true, ...ACADEMY_BRAND_SELECT } },
            enrollments: {
              where: { status: 'ACTIVE' },
              take: 1,
            },
          },
        });

        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }

        if (tenantContext.branchId) {
          const inBranch = player.enrollments.some((e) => e.branchId === tenantContext.branchId);
          if (!inBranch) {
            throw new ForbiddenException({
              code: ErrorCode.FORBIDDEN,
              message: 'Access restricted: player is not in your assigned branch',
            });
          }
        }

        // If player does not have a QR card code yet, generate default
        if (!player.qrCardCode) {
          const prefix = (player.tenant.slug || 'ACAD').toUpperCase().slice(0, 4);
          const membershipNumber =
            player.membershipNumber ||
            `${prefix}-${new Date().getFullYear()}-${player.id.slice(0, 6).toUpperCase()}`;
          const qrCardCode = crypto.randomBytes(16).toString('hex');
          const issuedAt = new Date();

          const updated = await tx.player.update({
            where: { id: player.id },
            data: {
              membershipNumber,
              qrCardCode,
              qrCardIssuedAt: issuedAt,
              qrCardRevokedAt: null,
            },
          });

          await this.auditService.logEvent(
            {
              tenantId: tenantContext.tenantId,
              actorUserId: tenantContext.actorUserId,
              action: 'PLAYER_QR_CARD_ISSUED',
              resourceType: 'Player',
              resourceId: player.id,
              metadata: {
                membershipNumber,
                issuedAt: issuedAt.toISOString(),
              },
            },
            tx,
          );

          return {
            playerId: updated.id,
            playerName: `${updated.firstName} ${updated.lastName}`,
            academyName: player.tenant.name,
            academyLogoUrl: player.tenant.logoUrl,
            academyBrandColor: player.tenant.brandColor,
            membershipNumber: updated.membershipNumber!,
            photoUrl: updated.photoUrl,
            qrCardCode: updated.qrCardCode!,
            issuedAt: updated.qrCardIssuedAt!.toISOString(),
            isRevoked: false,
            revokedAt: null,
          };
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
          issuedAt: player.qrCardIssuedAt
            ? player.qrCardIssuedAt.toISOString()
            : player.createdAt.toISOString(),
          isRevoked: Boolean(player.qrCardRevokedAt),
          revokedAt: player.qrCardRevokedAt ? player.qrCardRevokedAt.toISOString() : null,
        };
      },
    );
  }

  /**
   * Rotates a player's QR credential (e.g. if physical card was lost or compromised).
   * Generates a new cryptographically random card code, invalidating previous code.
   */
  async rotatePlayerQrCard(
    tenantContext: TenantContext,
    playerId: string,
    dto?: RotatePlayerQrCardRequest,
  ): Promise<PlayerQrCardResponse> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            tenant: { select: { id: true, slug: true, ...ACADEMY_BRAND_SELECT } },
            enrollments: {
              where: { status: 'ACTIVE' },
              take: 1,
            },
          },
        });

        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }

        if (tenantContext.branchId) {
          const inBranch = player.enrollments.some((e) => e.branchId === tenantContext.branchId);
          if (!inBranch) {
            throw new ForbiddenException({
              code: ErrorCode.FORBIDDEN,
              message: 'Access restricted: player is not in your assigned branch',
            });
          }
        }

        const newQrCardCode = crypto.randomBytes(16).toString('hex');
        const issuedAt = new Date();
        const prefix = (player.tenant.slug || 'ACAD').toUpperCase().slice(0, 4);
        const membershipNumber =
          player.membershipNumber ||
          `${prefix}-${new Date().getFullYear()}-${player.id.slice(0, 6).toUpperCase()}`;

        const updated = await tx.player.update({
          where: { id: player.id },
          data: {
            membershipNumber,
            qrCardCode: newQrCardCode,
            qrCardIssuedAt: issuedAt,
            qrCardRevokedAt: null,
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'PLAYER_QR_CARD_ROTATED',
            resourceType: 'Player',
            resourceId: player.id,
            metadata: {
              reason: dto?.reason || 'Player QR card rotated',
              rotatedAt: issuedAt.toISOString(),
            },
          },
          tx,
        );

        return {
          playerId: updated.id,
          playerName: `${updated.firstName} ${updated.lastName}`,
          academyName: player.tenant.name,
          academyLogoUrl: player.tenant.logoUrl,
          academyBrandColor: player.tenant.brandColor,
          membershipNumber: updated.membershipNumber!,
          photoUrl: updated.photoUrl,
          qrCardCode: updated.qrCardCode!,
          issuedAt: updated.qrCardIssuedAt!.toISOString(),
          isRevoked: false,
          revokedAt: null,
        };
      },
    );
  }

  /**
   * Revokes a player's QR credential without deleting the player.
   */
  async revokePlayerQrCard(
    tenantContext: TenantContext,
    playerId: string,
    dto: RevokePlayerQrCardRequest,
  ): Promise<PlayerQrCardResponse> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            tenant: { select: { id: true, ...ACADEMY_BRAND_SELECT } },
            enrollments: {
              where: { status: 'ACTIVE' },
              take: 1,
            },
          },
        });

        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }

        if (tenantContext.branchId) {
          const inBranch = player.enrollments.some((e) => e.branchId === tenantContext.branchId);
          if (!inBranch) {
            throw new ForbiddenException({
              code: ErrorCode.FORBIDDEN,
              message: 'Access restricted: player is not in your assigned branch',
            });
          }
        }

        const revokedAt = new Date();

        const updated = await tx.player.update({
          where: { id: player.id },
          data: {
            qrCardRevokedAt: revokedAt,
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'PLAYER_QR_CARD_REVOKED',
            resourceType: 'Player',
            resourceId: player.id,
            metadata: {
              reason: dto.reason,
              revokedAt: revokedAt.toISOString(),
            },
          },
          tx,
        );

        return {
          playerId: updated.id,
          playerName: `${updated.firstName} ${updated.lastName}`,
          academyName: player.tenant.name,
          academyLogoUrl: player.tenant.logoUrl,
          academyBrandColor: player.tenant.brandColor,
          membershipNumber:
            updated.membershipNumber ||
            `MEM-${new Date().getFullYear()}-${updated.id.slice(0, 6).toUpperCase()}`,
          photoUrl: updated.photoUrl,
          qrCardCode: updated.qrCardCode || '',
          issuedAt: updated.qrCardIssuedAt
            ? updated.qrCardIssuedAt.toISOString()
            : updated.createdAt.toISOString(),
          isRevoked: true,
          revokedAt: revokedAt.toISOString(),
        };
      },
    );
  }

  /**
   * Lists registration join requests for the current academy.
   */
  async listPlayerJoinRequests(
    tenantContext: TenantContext,
    status?: ApplicationStatus,
  ): Promise<PlayerJoinRequestItem[]> {
    // National ID and medical notes of a request follow the same rule as on the player (players.sensitive.read).
    const canViewSensitive = canViewSensitivePlayerData(tenantContext);
    return this.prisma.withTenantTransaction(tenantContext, async (tx) => {
      const items = await tx.playerRegistrationRequest.findMany({
        where: {
          tenantId: tenantContext.tenantId,
          ...(status ? { status: status as any } : {}),
        },
        orderBy: { createdAt: 'desc' },
      });

      return items.map((req) => ({
        id: req.id,
        tenantId: req.tenantId,
        applicantUserId: req.applicantUserId,
        playerName: req.playerName,
        contactEmail: req.contactEmail,
        contactPhone: req.contactPhone,
        dateOfBirth: req.dateOfBirth ? req.dateOfBirth.toISOString().split('T')[0] : null,
        guardianName: req.guardianName,
        guardianEmail: req.guardianEmail,
        gender: req.gender,
        jerseyNumber: req.jerseyNumber,
        ...(canViewSensitive ? { nationalId: req.nationalId, medicalNotes: req.medicalNotes } : {}),
        requesterType: req.requesterType,
        status: req.status as ApplicationStatus,
        reviewNotes: req.reviewNotes,
        reviewedByUserId: req.reviewedByUserId,
        reviewedAt: req.reviewedAt?.toISOString() || null,
        createdAt: req.createdAt.toISOString(),
      }));
    });
  }

  /**
   * Reviews and approves or rejects a player join request.
   */
  async reviewPlayerJoinRequest(
    tenantContext: TenantContext,
    requestId: string,
    dto: ReviewPlayerJoinRequest,
  ): Promise<PlayerJoinRequestItem> {
    const result = await this.prisma.withTenantTransaction(tenantContext, async (tx) => {
      // Coach authorization and scoping check
      if (tenantContext.role === 'COACH') {
        const coachMembership = await tx.tenantMembership.findUnique({
          where: {
            tenantId_userId: {
              tenantId: tenantContext.tenantId,
              userId: tenantContext.actorUserId,
            },
          },
        });

        if (!coachMembership?.canReviewApplications) {
          throw new ForbiddenException({
            code: ErrorCode.INSUFFICIENT_PERMISSIONS,
            message: 'Coach has not been delegated permission to review player applications',
          });
        }

        // Delegated coach may only act on their assigned branch or group
        if (coachMembership.branchId && dto.branchId && dto.branchId !== coachMembership.branchId) {
          throw new ForbiddenException({
            code: ErrorCode.FORBIDDEN,
            message: 'Coach can only review and assign players within their assigned branch',
          });
        }
      }

      const request = await tx.playerRegistrationRequest.findFirst({
        where: {
          id: requestId,
          tenantId: tenantContext.tenantId,
        },
      });

      if (!request) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'Player registration request not found in this academy',
        });
      }

      if (request.status === 'APPROVED') {
        throw new BadRequestException({
          code: ErrorCode.VALIDATION_FAILED,
          message: 'Registration request has already been approved',
        });
      }

      // The record (player or guardian) the applicant's account is linked to once the request is APPROVED.
      let accountLinkRecordId: string | null = null;

      if (dto.status === 'APPROVED') {
        // The reviewer said this is a player the academy already registered (owner decision 2027-01-01).
        const existingPlayer =
          dto.existingPlayerId && this.accounts && request.applicantUserId
            ? await this.accounts.chosenPlayer(tx, tenantContext, request, dto.existingPlayerId)
            : null;
        if (dto.existingPlayerId && !existingPlayer) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'This request has no account to link to a registered player',
          });
        }

        // Enforce SaaS plan player capacity limit (a registered player takes no new place)
        const sub = existingPlayer
          ? null
          : await tx.tenantSubscription.findUnique({
              where: { tenantId: tenantContext.tenantId },
              include: { plan: true },
            });
        if (sub?.plan?.maxPlayers) {
          const activePlayersCount = await tx.player.count({
            where: { tenantId: tenantContext.tenantId, status: 'ACTIVE' },
          });
          if (activePlayersCount >= sub.plan.maxPlayers) {
            throw new BadRequestException({
              code: ErrorCode.VALIDATION_FAILED,
              message:
                'بلغت الأكاديمية الحد الأقصى لعدد اللاعبين المسموح به في خطة الاشتراك الحالية (Subscription player limit reached)',
            });
          }
        }

        const names = request.playerName.trim().split(' ');
        const firstName = names[0] || request.playerName.trim();
        const lastName = names.slice(1).join(' ') || '-';

        let effectiveBranchId = dto.branchId || tenantContext.branchId;
        if (!effectiveBranchId) {
          const mainBranch = await tx.branch.findFirst({
            where: { tenantId: tenantContext.tenantId, status: 'ACTIVE' },
          });
          effectiveBranchId = mainBranch?.id;
        }

        // K6: who the approval links to the applicant's account depends on who asked.
        //  - PLAYER: the applicant IS the athlete -> players.user_id = applicant (player portal, /player).
        //  - GUARDIAN: the applicant is the child's guardian -> a guardian record with user_id = applicant
        //    (guardian portal, /guardian). The child's player record has no account.
        //  - no applicant (requests made before K6): nothing is linked, as before.
        const applicantId = request.applicantUserId;
        const linksPlayer = Boolean(applicantId) && request.requesterType === 'PLAYER';
        const linksGuardian = Boolean(applicantId) && request.requesterType === 'GUARDIAN';

        // Re-use an existing player record only when it is certainly the same person: the applicant's own player
        // profile (PLAYER), or a child of the same name this guardian is already linked to (GUARDIAN). K9: a name alone
        // is never enough - two different children can share a name - so any other request creates a new player, unless
        // the reviewer chose a registered one above.
        let player = linksPlayer
          ? await tx.player.findFirst({
              where: { tenantId: tenantContext.tenantId, userId: applicantId },
            })
          : linksGuardian
            ? await tx.player.findFirst({
                where: {
                  tenantId: tenantContext.tenantId,
                  firstName,
                  lastName,
                  guardians: { some: { userId: applicantId } },
                },
              })
            : null;

        if (existingPlayer && player && player.id !== existingPlayer.id) {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message: 'The applicant account is already linked to another player profile',
          });
        }
        if (!player && linksPlayer) {
          // (checked again, atomically, by link_join_request_account)
          // players.user_id is unique: one account holds at most one player profile (in any academy).
          const otherProfile = await this.applicantHasPlayerProfile(applicantId as string);
          if (otherProfile) {
            throw new ConflictException({
              code: ErrorCode.CONFLICT,
              message:
                'The applicant account already has a player profile; it cannot be linked to a second one',
            });
          }
        }

        player ??= existingPlayer;

        if (!player) {
          const qrCardCode = `QR-${tenantContext.tenantId.slice(0, 8)}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

          player = await tx.player.create({
            data: {
              tenantId: tenantContext.tenantId,
              firstName,
              lastName,
              emergencyContactName: request.guardianName || 'Guardian',
              emergencyContactPhone: request.contactPhone || '-',
              dateOfBirth: request.dateOfBirth || new Date(2012, 0, 1),
              // The rest of the shared form, as the applicant filled it (2026-11-25).
              gender: request.gender ?? 'MALE',
              nationalId: request.nationalId,
              medicalNotes: request.medicalNotes,
              status: 'ACTIVE',
              jerseyNumber: request.jerseyNumber,
              qrCardCode,
              qrCardIssuedAt: new Date(),
            },
          });
        }

        if (linksPlayer && player.userId !== applicantId) {
          accountLinkRecordId = player.id;
        }

        if (linksGuardian) {
          // GUARDIAN: the applicant's own guardian record for this child, linked to the account. An existing
          // guardian record already linked to this account (same child, earlier request) is reused.
          const linkedGuardian = await tx.guardian.findFirst({
            where: { tenantId: tenantContext.tenantId, playerId: player.id, userId: applicantId },
          });
          // The academy's own record of this guardian (same phone) gets the account instead of a second record.
          const registeredGuardianId =
            existingPlayer && !linkedGuardian && this.accounts
              ? await this.accounts.unlinkedGuardian(
                  tx,
                  tenantContext.tenantId,
                  player.id,
                  request.contactPhone,
                )
              : null;
          if (registeredGuardianId) {
            accountLinkRecordId = registeredGuardianId;
          } else if (!linkedGuardian) {
            const guardianName = (request.guardianName ?? '').trim();
            const hasPrimary = await tx.guardian.count({
              where: { tenantId: tenantContext.tenantId, playerId: player.id, isPrimary: true },
            });
            const guardian = await tx.guardian.create({
              data: {
                tenantId: tenantContext.tenantId,
                playerId: player.id,
                firstName: guardianName.split(' ')[0] || guardianName,
                lastName: guardianName.split(' ').slice(1).join(' ') || '-',
                phone: request.contactPhone || '-',
                email: request.contactEmail,
                relationship: 'GUARDIAN',
                isPrimary: hasPrimary === 0,
              },
            });
            accountLinkRecordId = guardian.id;
          }
        } else if (request.guardianName && request.contactPhone) {
          // PLAYER (or anonymous) request that names a guardian: contact-only guardian record, no account.
          const existingGuardian = await tx.guardian.findFirst({
            where: {
              tenantId: tenantContext.tenantId,
              playerId: player.id,
            },
          });
          if (!existingGuardian) {
            await tx.guardian.create({
              data: {
                tenantId: tenantContext.tenantId,
                playerId: player.id,
                firstName: request.guardianName.split(' ')[0] || request.guardianName,
                lastName: request.guardianName.split(' ').slice(1).join(' ') || '-',
                phone: request.contactPhone,
                // A PLAYER request's contactEmail is the player's own sign-in; the guardian's is stored apart.
                email: request.guardianEmail ?? null,
                relationship: 'GUARDIAN',
                isPrimary: true,
              },
            });
          }
        }

        if (effectiveBranchId) {
          const existingEnrollment = await tx.playerEnrollment.findFirst({
            where: {
              tenantId: tenantContext.tenantId,
              playerId: player.id,
              // A registered player stays in the branch they train in; moving them is a transfer.
              ...(existingPlayer ? { status: 'ACTIVE' as const } : { branchId: effectiveBranchId }),
            },
          });
          if (!existingEnrollment) {
            await tx.playerEnrollment.create({
              data: {
                tenantId: tenantContext.tenantId,
                playerId: player.id,
                branchId: effectiveBranchId,
                status: 'ACTIVE',
                startDate: new Date(),
              },
            });
          }
        }

        if (dto.groupId && !existingPlayer) {
          const existingGroupMember = await tx.groupMember.findFirst({
            where: {
              tenantId: tenantContext.tenantId,
              playerId: player.id,
              groupId: dto.groupId,
            },
          });
          if (!existingGroupMember) {
            await tx.groupMember.create({
              data: {
                tenantId: tenantContext.tenantId,
                playerId: player.id,
                groupId: dto.groupId,
                status: 'ACTIVE',
              },
            });
          }
        }
      }

      const updated = await tx.playerRegistrationRequest.update({
        where: { id: requestId },
        data: {
          status: dto.status as any,
          reviewNotes: dto.reviewNotes?.trim() || null,
          reviewedByUserId: tenantContext.actorUserId,
          reviewedAt: new Date(),
        },
      });

      // Item 5 (owner decision 2026-11-16): the runtime role cannot write players.user_id / guardians.user_id, so the
      // applicant's account is linked by link_join_request_account (definer). It re-checks that the caller reviews
      // join requests in this academy and that the request is APPROVED, so staff cannot link arbitrary accounts.
      if (accountLinkRecordId) {
        try {
          await tx.$executeRaw`SELECT public.link_join_request_account(${requestId}::uuid, ${accountLinkRecordId}::uuid)`;
        } catch (err) {
          const code = databaseFunctionErrorCode(err, ACCOUNT_LINK_ERRORS);
          if (code === 'PLAYER_PROFILE_EXISTS' || code === 'RECORD_ALREADY_LINKED') {
            throw new ConflictException({
              code: ErrorCode.CONFLICT,
              message: 'The applicant account is already linked to another player profile',
            });
          }
          if (code === 'LINK_NOT_PERMITTED') {
            throw new ForbiddenException({
              code: ErrorCode.INSUFFICIENT_PERMISSIONS,
              message: 'You are not allowed to review join requests in this academy',
            });
          }
          throw err;
        }
      }

      await this.auditService.logEvent(
        {
          tenantId: tenantContext.tenantId,
          actorUserId: tenantContext.actorUserId,
          action: `PLAYER_JOIN_REQUEST_${dto.status}`,
          resourceType: 'PlayerRegistrationRequest',
          resourceId: requestId,
          metadata: {
            playerName: request.playerName,
            status: dto.status,
            ...(dto.existingPlayerId ? { existingPlayerId: dto.existingPlayerId } : {}),
          },
        },
        tx,
      );

      return {
        id: updated.id,
        tenantId: updated.tenantId,
        applicantUserId: updated.applicantUserId,
        playerName: updated.playerName,
        contactEmail: updated.contactEmail,
        contactPhone: updated.contactPhone,
        dateOfBirth: updated.dateOfBirth ? updated.dateOfBirth.toISOString().split('T')[0] : null,
        guardianName: updated.guardianName,
        guardianEmail: updated.guardianEmail,
        requesterType: updated.requesterType,
        status: updated.status as ApplicationStatus,
        reviewNotes: updated.reviewNotes,
        reviewedByUserId: updated.reviewedByUserId,
        reviewedAt: updated.reviewedAt?.toISOString() || null,
        createdAt: updated.createdAt.toISOString(),
        _meta: {
          email: updated.contactEmail,
          applicantUserId: updated.applicantUserId,
          requesterType: updated.requesterType,
          tenantId: updated.tenantId,
          playerName: updated.playerName,
          // The person who applied: the guardian for a GUARDIAN request, the player otherwise.
          applicantName:
            updated.requesterType === 'GUARDIAN' ? updated.guardianName : updated.playerName,
          status: dto.status,
          reviewNotes: dto.reviewNotes,
        },
      };
    });

    // In-app notification for the applicant, after the commit (a failure never undoes the review).
    if (result._meta.applicantUserId) {
      await this.notifyJoinRequestApplicant(tenantContext, {
        applicantUserId: result._meta.applicantUserId,
        requesterType: result._meta.requesterType,
        playerName: result._meta.playerName,
        status: result._meta.status,
        reviewNotes: result._meta.reviewNotes ?? null,
      });
    }

    // Dispatch email outside transaction (fire-and-forget)
    if (
      result._meta.email &&
      (result._meta.status === 'APPROVED' ||
        result._meta.status === 'REJECTED' ||
        result._meta.status === 'MORE_INFO_REQUESTED')
    ) {
      const tenant = await this.prisma
        .withTenantTransaction(
          { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
          (tx) =>
            tx.tenant.findUnique({
              where: { id: tenantContext.tenantId },
              select: ACADEMY_BRAND_SELECT,
            }),
        )
        .catch(() => null);
      void this.dispatchPlayerReviewEmail({
        email: result._meta.email,
        playerName: result._meta.playerName,
        status: result._meta.status,
        academyName: tenant?.name ?? 'Academy',
        brand: tenant,
        requesterType: result._meta.requesterType,
        applicantName: result._meta.applicantName,
        reviewNotes: result._meta.reviewNotes ?? null,
      });
    }

    // Strip internal _meta before returning
    const { _meta: _m, ...publicResult } = result as any;
    return publicResult as PlayerJoinRequestItem;
  }

  /**
   * Whether an account already holds a player profile in any academy. Read under the account's own actor context
   * (RLS players_portal_user), because the reviewing staff member cannot see other academies' players.
   */
  private async applicantHasPlayerProfile(applicantUserId: string): Promise<boolean> {
    const count = await this.prisma.withAuthLookupTransaction(
      { actorUserId: applicantUserId },
      (tx) => tx.player.count({ where: { userId: applicantUserId } }),
    );
    return count > 0;
  }

  /**
   * In-app notification for a reviewed join request. The link opens the portal that matches the requester:
   * /player for a PLAYER, /guardian for a GUARDIAN. Failures are logged, never thrown (the review is committed).
   */
  private async notifyJoinRequestApplicant(
    tenantContext: TenantContext,
    review: {
      applicantUserId: string;
      requesterType: 'PLAYER' | 'GUARDIAN';
      playerName: string;
      status: string;
      reviewNotes: string | null;
    },
  ): Promise<void> {
    const portalHref = review.requesterType === 'GUARDIAN' ? '/guardian' : '/player';
    const content =
      review.status === 'APPROVED'
        ? {
            title: 'Join Request Approved',
            body: `Your request to join the academy for "${review.playerName}" has been approved!`,
            href: portalHref,
          }
        : review.status === 'REJECTED'
          ? {
              title: 'Join Request Update',
              body: `Your join request for "${review.playerName}" was rejected: ${review.reviewNotes ?? 'Not accepted at this time.'}`,
              href: '/',
            }
          : review.status === 'MORE_INFO_REQUESTED'
            ? {
                title: 'Additional Information Required',
                body: `Additional details required for "${review.playerName}": ${review.reviewNotes ?? 'Please contact the academy.'}`,
                href: portalHref,
              }
            : null;
    if (!content) return;
    try {
      await this.notificationsService.createNotification({
        userId: review.applicantUserId,
        senderUserId: tenantContext.actorUserId,
        tenantId: tenantContext.tenantId,
        type: 'PLAYER_REGISTRATION',
        ...content,
      });
    } catch (err) {
      this.logger.warn(`Failed to notify join request applicant: ${(err as Error)?.message}`);
    }
  }

  /**
   * Review e-mail to the join request's contact address (outside the transaction). For an applicant whose account is
   * still pending this is the only channel: they cannot sign in to read in-app notifications until approval.
   * Every user-supplied value is HTML-escaped.
   */
  private async dispatchPlayerReviewEmail(review: {
    email: string;
    playerName: string;
    status: 'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUESTED';
    academyName: string;
    brand: AcademyBrand | null;
    requesterType: 'PLAYER' | 'GUARDIAN';
    applicantName: string | null;
    reviewNotes: string | null;
  }): Promise<void> {
    if (!this.emailService) return;
    try {
      await this.emailService.sendJoinRequestDecision({
        to: review.email,
        applicantName: review.applicantName,
        playerName: review.playerName,
        academyName: review.academyName,
        brand: review.brand,
        status: review.status,
        requesterType: review.requesterType,
        notes: review.reviewNotes,
      });
    } catch (err: any) {
      this.logger.warn(`Failed to dispatch player review email: ${err?.message}`);
    }
  }

  /**
   * Generates a pre-deletion impact assessment report for a player.
   * Inspects active enrollments, group memberships, attendance, evaluations, subscriptions, and financial records.
   */
  async getPlayerDeletionImpact(
    tenantContext: TenantContext,
    playerId: string,
  ): Promise<PlayerDeletionImpact> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            enrollments: true,
            groupMemberships: true,
            _count: {
              select: {
                attendanceEvents: true,
                evaluations: true,
                subscriptions: true,
                financialTransactions: true,
              },
            },
          },
        });

        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }

        const activeEnrollments = player.enrollments.filter((e) => e.status === 'ACTIVE').length;
        const activeGroupMemberships = player.groupMemberships.filter(
          (m) => m.status === 'ACTIVE',
        ).length;

        const warnings: string[] = [];
        if (activeEnrollments > 0) {
          warnings.push(
            `Player has ${activeEnrollments} active branch enrollment(s) that will be terminated.`,
          );
        }
        if (activeGroupMemberships > 0) {
          warnings.push(
            `Player is assigned to ${activeGroupMemberships} active training group(s).`,
          );
        }
        if (player._count.attendanceEvents > 0) {
          warnings.push(
            `Player has ${player._count.attendanceEvents} attendance event(s) which will remain archived.`,
          );
        }
        if (player._count.financialTransactions > 0) {
          warnings.push(
            `Player has ${player._count.financialTransactions} financial transaction(s) preserved in audit history.`,
          );
        }

        return {
          playerId: player.id,
          playerName: `${player.firstName} ${player.lastName}`,
          activeEnrollments,
          activeGroupMemberships,
          attendanceRecordsCount: player._count.attendanceEvents,
          evaluationsCount: player._count.evaluations,
          activeSubscriptionsCount: player._count.subscriptions,
          financialTransactionsCount: player._count.financialTransactions,
          canSafelyArchive: true,
          warnings,
        };
      },
    );
  }

  /**
   * Safely archives (soft-deletes) a player.
   * Sets status to INACTIVE, closes active branch enrollments, closes group memberships, revokes QR cards,
   * while preserving all attendance sessions, evaluation scores, invoices, and ledger transactions.
   */
  async safeDeletePlayer(
    tenantContext: TenantContext,
    playerId: string,
  ): Promise<PlayerDeletionResponse> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: {
            tenantId_id: {
              tenantId: tenantContext.tenantId,
              id: playerId,
            },
          },
          include: {
            enrollments: { where: { status: 'ACTIVE' } },
            groupMemberships: { where: { status: 'ACTIVE' } },
          },
        });

        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found',
          });
        }

        if (tenantContext.branchId) {
          const inBranch = player.enrollments.some((e) => e.branchId === tenantContext.branchId);
          if (!inBranch) {
            throw new ForbiddenException({
              code: ErrorCode.FORBIDDEN,
              message: 'Cannot delete player outside your assigned branch',
            });
          }
        }

        const now = new Date();

        // 1. Soft-delete player
        await tx.player.update({
          where: { id: player.id },
          data: {
            status: 'INACTIVE',
            qrCardRevokedAt: player.qrCardRevokedAt || now,
          },
        });

        // 2. Terminate active branch enrollments
        await tx.playerEnrollment.updateMany({
          where: {
            tenantId: tenantContext.tenantId,
            playerId: player.id,
            status: 'ACTIVE',
          },
          data: {
            status: 'CANCELLED',
            endDate: now,
          },
        });

        // 3. Deactivate active group memberships
        await tx.groupMember.updateMany({
          where: {
            tenantId: tenantContext.tenantId,
            playerId: player.id,
            status: 'ACTIVE',
          },
          data: {
            status: 'INACTIVE',
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'PLAYER_SOFT_DELETED',
            resourceType: 'Player',
            resourceId: player.id,
            metadata: {
              playerName: `${player.firstName} ${player.lastName}`,
              closedEnrollmentsCount: player.enrollments.length,
              closedGroupsCount: player.groupMemberships.length,
            },
          },
          tx,
        );

        return {
          success: true,
          message:
            'تمت أرشفة اللاعب بنجاح مع الحفاظ الكامل على السجلات المالية والحضور (Player successfully archived with complete history preserved)',
          playerId: player.id,
        };
      },
    );
  }
}
