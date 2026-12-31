import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AnnouncementView,
  type CreatePlatformAnnouncementRequestSchema,
  ErrorCode,
  type PlatformAnnouncementItem,
  type PublicPlatformInfo,
  type RegistrationOffer,
  type UpdatePlatformAnnouncementRequest,
} from '@academy/shared';
import type { PlatformAnnouncement, Prisma, TenantTransactionClient } from '@academy/database';
import type { z } from 'zod';
import { money } from '../../common/money';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';

type CreateAnnouncement = z.output<typeof CreatePlatformAnnouncementRequestSchema>;

/** The landing page is open to everyone: its answer is kept this long instead of asking the database every visit. */
const PUBLIC_INFO_TTL_MS = 60_000;
/** More than this at once is noise, on the landing page and in the app. */
const SHOWN_AT_ONCE = 3;

interface OfferColumns {
  offerFreeMonths: number | null;
  offerDiscountPercent: number | null;
  offerDiscountMonths: number | null;
}

export function offerOf(row: OfferColumns): RegistrationOffer | null {
  if (!row.offerFreeMonths && !row.offerDiscountPercent) return null;
  return {
    freeMonths: row.offerFreeMonths ?? null,
    discountPercent: row.offerDiscountPercent ?? null,
    discountMonths: row.offerDiscountMonths ?? null,
  };
}

/**
 * Announcements written by the platform admins (owner decision 2026-12-31): on the landing page, inside the app, or
 * both, for a period. One may carry an offer: the database records it on every academy application sent while it runs
 * (trigger academy_applications_offer) and approval gives it, whatever happens to the announcement later.
 */
@Injectable()
export class AnnouncementsService {
  private publicInfo: { expiresAt: number; value: Promise<PublicPlatformInfo> } | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(actorUserId: string): Promise<PlatformAnnouncementItem[]> {
    return this.prisma.withPlatformAdminTransaction({ actorUserId }, async (tx) => {
      const rows = await tx.platformAnnouncement.findMany({ orderBy: { createdAt: 'desc' } });
      return rows.map(toItem);
    });
  }

  async create(actorUserId: string, dto: CreateAnnouncement): Promise<PlatformAnnouncementItem> {
    return this.save(actorUserId, 'PLATFORM_ANNOUNCEMENT_CREATE', (tx) =>
      tx.platformAnnouncement.create({
        data: columnsOf(dto) as Prisma.PlatformAnnouncementCreateInput,
      }),
    );
  }

  /** Edits, stops or shows again. An academy that already registered keeps the offer it registered with. */
  async update(
    actorUserId: string,
    id: string,
    dto: UpdatePlatformAnnouncementRequest,
  ): Promise<PlatformAnnouncementItem> {
    return this.save(actorUserId, 'PLATFORM_ANNOUNCEMENT_UPDATE', async (tx) => {
      if (!(await tx.platformAnnouncement.findUnique({ where: { id }, select: { id: true } }))) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'Announcement not found',
        });
      }
      return tx.platformAnnouncement.update({ where: { id }, data: columnsOf(dto) });
    });
  }

  /** For visitors who are not signed in. */
  async getPublicInfo(): Promise<PublicPlatformInfo> {
    if (!this.publicInfo || this.publicInfo.expiresAt <= Date.now()) {
      const entry = { expiresAt: Date.now() + PUBLIC_INFO_TTL_MS, value: this.readPublicInfo() };
      this.publicInfo = entry;
      entry.value.catch(() => {
        // A failure is not kept: the next visitor asks again.
        if (this.publicInfo === entry) this.publicInfo = null;
      });
    }
    return this.publicInfo.value;
  }

  /** The announcements a signed-in user sees in the app: for everyone, or for what they are here. */
  async listForUser(userId: string): Promise<AnnouncementView[]> {
    return this.prisma.withPortalUserTransaction({ actorUserId: userId }, async (tx) => {
      const rows = await tx.platformAnnouncement.findMany({
        where: { ...running(), showInApp: true },
        orderBy: { startsAt: 'desc' },
      });
      if (rows.length === 0) return [];
      const audience = new Set<string>(['ALL']);
      if (rows.some((r) => r.targetRole !== 'ALL')) {
        const [memberships, children] = await Promise.all([
          tx.tenantMembership.findMany({
            where: { userId, status: 'ACTIVE' },
            select: { role: true },
          }),
          tx.guardian.count({ where: { userId } }),
        ]);
        for (const m of memberships) audience.add(m.role === 'COACH' ? 'COACH' : 'ACADEMY_ADMIN');
        if (children > 0) audience.add('GUARDIAN');
      }
      return rows
        .filter((r) => audience.has(r.targetRole))
        .slice(0, SHOWN_AT_ONCE)
        .map(toView);
    });
  }

  private async readPublicInfo(): Promise<PublicPlatformInfo> {
    const [plans, rows] = await Promise.all([
      this.prisma.saaSPlan.findMany({ where: { isActive: true } }),
      this.prisma.platformAnnouncement.findMany({
        where: running(),
        // The same order as the trigger that records the offer on an application.
        orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      }),
    ]);
    const offerRow = rows.find((r) => offerOf(r));
    return {
      plans: plans
        .map((p) => ({
          code: p.code,
          name: p.name,
          description: p.description,
          priceMonthly: money(p.priceMonthly),
          priceYearly: money(p.priceYearly),
          currency: p.currency,
          maxBranches: p.maxBranches,
          maxPlayers: p.maxPlayers,
          maxCoaches: p.maxCoaches,
        }))
        // Cheapest first; a plan priced by agreement (0) comes last.
        .sort((a, b) => (a.priceMonthly || Infinity) - (b.priceMonthly || Infinity) || 0),
      announcements: rows
        .filter((r) => r.showOnLanding)
        .slice(0, SHOWN_AT_ONCE)
        .map(toView),
      offer: offerRow
        ? {
            ...offerOf(offerRow)!,
            title: offerRow.title,
            endsAt: offerRow.endsAt!.toISOString(),
          }
        : null,
    };
  }

  /** Writes, then checks the result as a whole: a change of one field can break a rule about several. */
  private async save(
    actorUserId: string,
    action: string,
    write: (tx: TenantTransactionClient) => Promise<PlatformAnnouncement>,
  ): Promise<PlatformAnnouncementItem> {
    const item = await this.prisma.withPlatformAdminTransaction({ actorUserId }, async (tx) => {
      const row = await write(tx).catch((err: unknown) => {
        throw asValidationError(err);
      });
      if (row.isActive && offerOf(row)) await assertOnlyOffer(tx, row);
      await this.audit.logEvent(
        {
          actorUserId,
          action,
          resourceType: 'PlatformAnnouncement',
          resourceId: row.id,
          metadata: { title: row.title, isActive: row.isActive, offer: offerOf(row) },
        },
        tx,
      );
      return toItem(row);
    });
    this.publicInfo = null;
    return item;
  }
}

const running = (now = new Date()) => ({
  isActive: true,
  startsAt: { lte: now },
  OR: [{ endsAt: null }, { endsAt: { gt: now } }],
});

/** Two offers at the same time would leave nobody sure what a new academy gets. */
async function assertOnlyOffer(
  tx: TenantTransactionClient,
  row: PlatformAnnouncement,
): Promise<void> {
  const other = await tx.platformAnnouncement.findFirst({
    where: {
      id: { not: row.id },
      isActive: true,
      OR: [{ offerFreeMonths: { not: null } }, { offerDiscountPercent: { not: null } }],
      startsAt: { lt: row.endsAt! },
      endsAt: { gt: row.startsAt },
    },
    select: { title: true },
  });
  if (other) {
    throw new ConflictException({
      code: 'OFFER_OVERLAP',
      message: `Another offer runs in the same period: ${other.title}`,
    });
  }
}

const CHECKS: Record<string, string> = {
  platform_announcements_period: 'The announcement must end after it starts',
  platform_announcements_button: 'The button needs a text and a valid link',
  platform_announcements_offer_ends: 'An offer needs an end date',
};

function asValidationError(err: unknown): unknown {
  const text = err instanceof Error ? err.message : '';
  const failed = Object.keys(CHECKS).find((name) => text.includes(name));
  if (!failed) return err;
  return new BadRequestException({ code: ErrorCode.VALIDATION_FAILED, message: CHECKS[failed] });
}

function columnsOf(dto: UpdatePlatformAnnouncementRequest): Prisma.PlatformAnnouncementUpdateInput {
  const { offer, startsAt, endsAt, ...plain } = dto;
  return {
    ...plain,
    ...(startsAt !== undefined ? { startsAt: new Date(startsAt) } : {}),
    ...(endsAt !== undefined ? { endsAt: endsAt === null ? null : new Date(endsAt) } : {}),
    ...(offer !== undefined
      ? {
          offerFreeMonths: offer?.freeMonths ?? null,
          offerDiscountPercent: offer?.discountPercent ?? null,
          offerDiscountMonths: offer?.discountMonths ?? null,
        }
      : {}),
  };
}

function toView(row: PlatformAnnouncement): AnnouncementView {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    type: row.type,
    buttonLabel: row.buttonLabel,
    buttonUrl: row.buttonUrl,
    offer: offerOf(row),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt?.toISOString() ?? null,
  };
}

function toItem(row: PlatformAnnouncement): PlatformAnnouncementItem {
  return {
    ...toView(row),
    targetRole: row.targetRole,
    isActive: row.isActive,
    showOnLanding: row.showOnLanding,
    showInApp: row.showInApp,
    createdAt: row.createdAt.toISOString(),
  };
}
