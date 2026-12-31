import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantTransactionClient } from '@academy/database';
import {
  ErrorCode,
  playerImportKey,
  type ImportPlayerRow,
  type ImportPlayersRequest,
  type ImportPlayersResponse,
  type TenantContext,
} from '@academy/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';

const refuse = (message: string) =>
  new BadRequestException({ code: ErrorCode.VALIDATION_FAILED, message });

/**
 * Registers many players at once from the academy's own sheet (owner decision 2026-12-31): the same records as one
 * registration (player, primary guardian, branch enrollment, group), saved together or not at all. A child already in
 * the academy is left out, so sending the same sheet again adds only what is new. No sign-in accounts and no e-mails.
 */
@Injectable()
export class PlayerImportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async importPlayers(
    tenantContext: TenantContext,
    dto: ImportPlayersRequest,
  ): Promise<ImportPlayersResponse> {
    const { tenantId, actorUserId } = tenantContext;
    if (tenantContext.branchId && tenantContext.branchId !== dto.branchId) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Cannot enroll player outside your assigned branch',
      });
    }

    return this.prisma.withTenantTransaction({ tenantId, actorUserId }, async (tx) => {
      // One import at a time in an academy: a second click waits, then finds the players already there.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`player-import:${tenantId}`}, 0))`;

      const { fresh, duplicateRows } = await this.withoutDuplicates(tx, tenantId, dto.players);
      const result = { created: fresh.length, duplicateRows };
      const sports = await this.checkPlaces(tx, tenantId, dto, fresh);
      if (dto.dryRun || fresh.length === 0) return result;

      const today = new Date();
      const rows = fresh.map((p) => ({ ...p, id: randomUUID() }));
      await tx.player.createMany({
        data: rows.map((p) => ({
          id: p.id,
          tenantId,
          firstName: p.firstName,
          lastName: p.lastName,
          gender: p.gender,
          dateOfBirth: new Date(p.dateOfBirth),
          jerseyNumber: p.jerseyNumber ?? null,
          emergencyContactName: p.guardianName,
          emergencyContactPhone: p.guardianPhone,
          status: 'ACTIVE' as const,
        })),
      });
      await tx.guardian.createMany({
        data: rows.map((p) => {
          const [first, ...rest] = p.guardianName.split(/\s+/);
          return {
            tenantId,
            playerId: p.id,
            firstName: first ?? p.guardianName,
            lastName: rest.join(' ') || p.lastName,
            relationship: 'FATHER' as const,
            phone: p.guardianPhone,
            isPrimary: true,
          };
        }),
      });
      await tx.playerEnrollment.createMany({
        data: rows.map((p) => ({
          tenantId,
          playerId: p.id,
          branchId: dto.branchId,
          sport: (p.groupId && sports.get(p.groupId)) || dto.sport,
          status: 'ACTIVE' as const,
          startDate: today,
        })),
      });
      const members = rows.flatMap((p) =>
        p.groupId
          ? [
              {
                tenantId,
                groupId: p.groupId,
                playerId: p.id,
                status: 'ACTIVE' as const,
                startDate: today,
              },
            ]
          : [],
      );
      if (members.length > 0) await tx.groupMember.createMany({ data: members });

      await this.auditService.logEvent(
        {
          tenantId,
          actorUserId,
          action: 'PLAYERS_IMPORT',
          resourceType: 'Branch',
          resourceId: dto.branchId,
          metadata: {
            created: rows.length,
            duplicates: duplicateRows.length,
            playerIds: rows.map((p) => p.id),
          },
        },
        tx,
      );
      return result;
    });
  }

  private async withoutDuplicates(
    tx: TenantTransactionClient,
    tenantId: string,
    players: ImportPlayerRow[],
  ): Promise<{ fresh: ImportPlayerRow[]; duplicateRows: number[] }> {
    const existing = await tx.player.findMany({
      where: { tenantId },
      select: {
        firstName: true,
        lastName: true,
        emergencyContactPhone: true,
        guardians: { select: { phone: true } },
      },
    });
    const known = new Set(
      existing.flatMap((p) =>
        [p.emergencyContactPhone, ...p.guardians.map((g) => g.phone)].map((phone) =>
          playerImportKey(`${p.firstName} ${p.lastName}`, phone),
        ),
      ),
    );
    const fresh: ImportPlayerRow[] = [];
    const duplicateRows: number[] = [];
    for (const p of players) {
      const key = playerImportKey(`${p.firstName} ${p.lastName}`, p.guardianPhone);
      if (known.has(key)) {
        duplicateRows.push(p.row);
      } else {
        known.add(key);
        fresh.push(p);
      }
    }
    return { fresh, duplicateRows };
  }

  /** The branch, the groups and the academy's plan must have room for all of them. Returns each group's sport. */
  private async checkPlaces(
    tx: TenantTransactionClient,
    tenantId: string,
    dto: ImportPlayersRequest,
    players: ImportPlayerRow[],
  ) {
    const branch = await tx.branch.findUnique({
      where: { tenantId_id: { tenantId, id: dto.branchId } },
      select: { status: true, capacity: true },
    });
    if (!branch || branch.status !== 'ACTIVE') {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Specified branch not found or inactive',
      });
    }
    if (branch.capacity !== null) {
      const enrolled = await tx.playerEnrollment.count({
        where: { tenantId, branchId: dto.branchId, status: 'ACTIVE' },
      });
      if (enrolled + players.length > branch.capacity) {
        const free = Math.max(0, branch.capacity - enrolled);
        throw refuse(
          `الفرع فاضل فيه ${free} مكان بس، والشيت فيه ${players.length} لاعب (Branch has ${free} places left for ${players.length} players)`,
        );
      }
    }

    const wanted = new Map<string, number>();
    for (const p of players) {
      if (p.groupId) wanted.set(p.groupId, (wanted.get(p.groupId) ?? 0) + 1);
    }
    const groups = await tx.trainingGroup.findMany({
      where: { tenantId, id: { in: [...wanted.keys()] }, branchId: dto.branchId, status: 'ACTIVE' },
      select: {
        id: true,
        name: true,
        sport: true,
        capacity: true,
        _count: { select: { members: { where: { status: 'ACTIVE' } } } },
      },
    });
    if (groups.length !== wanted.size) {
      throw refuse('Training group not found or inactive in this branch');
    }
    for (const g of groups) {
      if (g.capacity === null) continue;
      const free = Math.max(0, g.capacity - g._count.members);
      const count = wanted.get(g.id)!;
      if (count > free) {
        throw refuse(
          `مجموعة "${g.name}" فاضل فيها ${free} مكان بس، والشيت فيه ${count} لاعب ليها (Group has ${free} places left for ${count} players)`,
        );
      }
    }

    // The same limit as approving a join request.
    const subscription = await tx.tenantSubscription.findUnique({
      where: { tenantId },
      select: { plan: { select: { maxPlayers: true } } },
    });
    const limit = subscription?.plan?.maxPlayers;
    if (limit) {
      const active = await tx.player.count({ where: { tenantId, status: 'ACTIVE' } });
      if (active + players.length > limit) {
        const free = Math.max(0, limit - active);
        throw refuse(
          `باقة الأكاديمية فاضل فيها ${free} لاعب بس، والشيت فيه ${players.length} (Subscription player limit: ${free} left for ${players.length} players)`,
        );
      }
    }
    return new Map(groups.map((g) => [g.id, g.sport]));
  }
}
