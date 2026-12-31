import * as crypto from 'node:crypto';
import { ACADEMY_BRAND_SELECT } from '../../common/academy-brand';
import { money, moneyOrNull } from '../../common/money';
import { currentMonthlyPrice, runningDiscount } from '../../common/platform-price';
import { EmailService } from '../email/email.service';
import { FinancePlansService } from './finance-plans.service';
import {
  applyParts,
  nextPeriodStart,
  RENEWAL_INCLUDE,
  renewSubscriptions,
  spreadPayment,
  SUBSCRIPTION_ORDER,
  summarizeSubscriptions,
  groupByPlayer,
} from './subscription-renewal';
import {
  Inject,
  Injectable,
  Optional,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { TenantTransactionClient } from '@academy/database';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  accountNotifications,
  ErrorCode,
  Permission,
  hasPermission,
  type TenantRole,
  type TenantContext,
  type TenantSubscriptionItem,
  type PlayerSubscriptionPlanItem,
  type CreatePlayerSubscriptionPlanRequest,
  type PlayerSubscriptionItem,
  type CreatePlayerSubscriptionRequest,
  type FinancialTransactionItem,
  type RecordPlayerPaymentRequest,
  type ReverseTransactionRequest,
  type RecordSessionExpenseRequest,
  type ApproveExpenseRequest,
  type RejectExpenseRequest,
  type SessionCashierSummary,
  type CloseSessionCashierRequest,
  type AcademyFinancialDashboardMetrics,
} from '@academy/shared';

type PaymentReceiptEmail = Parameters<EmailService['sendPaymentReceipt']>[0];

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(FinancePlansService) private readonly plansService: FinancePlansService,
    @Optional()
    @Inject(NotificationsService)
    private readonly notificationsService?: NotificationsService,
    @Optional() @Inject(EmailService) private readonly emailService?: EmailService,
  ) {}

  /**
   * Retrieves active SaaS subscription details and feature entitlements for the current Academy.
   */
  async getTenantSubscription(tenantContext: TenantContext): Promise<TenantSubscriptionItem> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantContext.tenantId },
          include: {
            subscription: {
              include: { plan: true },
            },
          },
        });

        if (!tenant) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Academy not found',
          });
        }

        // If subscription hasn't been created yet, fallback to default active Starter
        let sub = tenant.subscription;
        if (!sub) {
          sub = await tx.tenantSubscription.create({
            data: {
              tenantId: tenant.id,
              planCode: 'STARTER',
              status: 'ACTIVE',
              billingCycle: 'MONTHLY',
              renewalDate: new Date(Date.now() + 30 * 86400000),
            },
            include: { plan: true },
          });
        }

        const currentPrice = currentMonthlyPrice(sub);

        return {
          id: sub.id,
          tenantId: sub.tenantId,
          tenantName: tenant.name,
          planCode: sub.planCode as any,
          planName: sub.plan.name,
          status: sub.status as any,
          billingCycle: sub.billingCycle as any,
          negotiatedPrice: moneyOrNull(sub.negotiatedPrice),
          discountPercent: runningDiscount(sub)?.percent ?? null,
          discountEndsAt: runningDiscount(sub)?.endsAt.toISOString() ?? null,
          currentPrice,
          currency: sub.currency,
          startDate: sub.startDate.toISOString(),
          renewalDate: sub.renewalDate.toISOString(),
          trialEndsAt: sub.trialEndsAt ? sub.trialEndsAt.toISOString() : null,
          graceEndsAt: sub.graceEndsAt ? sub.graceEndsAt.toISOString() : null,
          autoRenew: sub.autoRenew,
          maxBranches: sub.plan.maxBranches,
          maxPlayers: sub.plan.maxPlayers,
          maxCoaches: sub.plan.maxCoaches,
          features: (sub.plan.features as Record<string, unknown>) ?? {},
        };
      },
    );
  }

  /**
   * Lists player membership plans defined by this Academy.
   * Delegates to FinancePlansService.
   */
  async listPlayerSubscriptionPlans(
    tenantContext: TenantContext,
    branchId?: string,
  ): Promise<PlayerSubscriptionPlanItem[]> {
    return this.plansService.listPlayerSubscriptionPlans(tenantContext, branchId);
  }

  /**
   * Creates a new player membership plan for the Academy.
   * Delegates to FinancePlansService.
   */
  async createPlayerSubscriptionPlan(
    tenantContext: TenantContext,
    dto: CreatePlayerSubscriptionPlanRequest,
  ): Promise<PlayerSubscriptionPlanItem> {
    return this.plansService.createPlayerSubscriptionPlan(tenantContext, dto);
  }

  /**
   * Lists player subscriptions with status, overdue balance, and player info.
   */
  async listPlayerSubscriptions(
    tenantContext: TenantContext,
    query?: {
      status?: string;
      search?: string;
      playerId?: string;
      /** Only subscriptions with an unpaid balance, the longest overdue first. */
      unpaid?: boolean;
      limit?: number;
      offset?: number;
    },
  ): Promise<PlayerSubscriptionItem[]> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        await renewSubscriptions(tx, tenantContext.tenantId);
        const take = Math.min(query?.limit ?? 50, 100);
        const skip = query?.offset ?? 0;

        const where: Record<string, any> = { tenantId: tenantContext.tenantId };
        if (query?.status) {
          where.status = query.status;
        }
        if (query?.playerId) {
          where.playerId = query.playerId;
        }
        if (query?.unpaid) {
          where.outstandingBalance = { gt: 0 };
        }
        if (query?.search?.trim()) {
          const s = query.search.trim();
          where.player = {
            OR: [
              { firstName: { contains: s, mode: 'insensitive' } },
              { lastName: { contains: s, mode: 'insensitive' } },
            ],
          };
        }

        const subs = await tx.playerSubscription.findMany({
          where,
          take,
          skip,
          orderBy: query?.unpaid ? { dueDate: 'asc' } : { createdAt: 'desc' },
          include: {
            player: { select: { firstName: true, lastName: true } },
            plan: { select: { name: true } },
          },
        });

        return subs.map((s) => ({
          id: s.id,
          tenantId: s.tenantId,
          playerId: s.playerId,
          playerName: `${s.player.firstName} ${s.player.lastName}`,
          planId: s.planId,
          planName: s.plan?.name ?? null,
          status: s.status as any,
          startDate: s.startDate.toISOString().slice(0, 10),
          dueDate: s.dueDate.toISOString().slice(0, 10),
          renewalDate: s.renewalDate ? s.renewalDate.toISOString().slice(0, 10) : null,
          feeAmount: money(s.feeAmount),
          discountAmount: money(s.discountAmount),
          discountReason: s.discountReason,
          paidAmount: money(s.paidAmount),
          outstandingBalance: money(s.outstandingBalance),
          lastPaymentDate: s.lastPaymentDate ? s.lastPaymentDate.toISOString() : null,
          notes: s.notes,
        }));
      },
    );
  }

  /**
   * Retrieves single player's active subscription details.
   */
  async getPlayerSubscription(
    tenantContext: TenantContext,
    playerId: string,
  ): Promise<PlayerSubscriptionItem | null> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        await renewSubscriptions(tx, tenantContext.tenantId, playerId);
        const sub = await tx.playerSubscription.findFirst({
          where: { tenantId: tenantContext.tenantId, playerId },
          orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
          include: {
            player: { select: { firstName: true, lastName: true } },
            plan: { select: { name: true } },
          },
        });

        if (!sub) return null;

        return {
          id: sub.id,
          tenantId: sub.tenantId,
          playerId: sub.playerId,
          playerName: `${sub.player.firstName} ${sub.player.lastName}`,
          planId: sub.planId,
          planName: sub.plan?.name ?? null,
          status: sub.status as any,
          startDate: sub.startDate.toISOString().slice(0, 10),
          dueDate: sub.dueDate.toISOString().slice(0, 10),
          renewalDate: sub.renewalDate ? sub.renewalDate.toISOString().slice(0, 10) : null,
          feeAmount: money(sub.feeAmount),
          discountAmount: money(sub.discountAmount),
          discountReason: sub.discountReason,
          paidAmount: money(sub.paidAmount),
          outstandingBalance: money(sub.outstandingBalance),
          lastPaymentDate: sub.lastPaymentDate ? sub.lastPaymentDate.toISOString() : null,
          notes: sub.notes,
        };
      },
    );
  }

  /**
   * Enrolls a player in a subscription.
   */
  async createPlayerSubscription(
    tenantContext: TenantContext,
    dto: CreatePlayerSubscriptionRequest,
  ): Promise<PlayerSubscriptionItem> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const player = await tx.player.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: dto.playerId } },
        });

        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Player not found in this academy',
          });
        }

        const netFee = Math.max(0, dto.feeAmount - (dto.discountAmount || 0));

        // Subscriptions renew by themselves (2026-12-30): entering a month already billed would charge it twice.
        const readExisting = () =>
          tx.playerSubscription.findMany({
            where: { tenantId: tenantContext.tenantId, playerId: dto.playerId },
            include: RENEWAL_INCLUDE,
            orderBy: SUBSCRIPTION_ORDER,
          });
        let existing = await readExisting();
        // A player with none is given this one, not the academy's unified subscription first.
        if (
          existing.length > 0 &&
          (await renewSubscriptions(tx, tenantContext.tenantId, dto.playerId)) > 0
        ) {
          existing = await readExisting();
        }
        const latest = existing.at(-1);
        if (latest?.status === 'EXEMPT') {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message:
              'اللاعب معفي من الاشتراك. غيّره الأول من "تعديل الاشتراك" (The player is exempt; change it with "Edit subscription" first)',
          });
        }
        const renewsOn = nextPeriodStart(existing);
        const startDate = dto.startDate ? new Date(dto.startDate) : new Date();
        if (
          latest &&
          renewsOn &&
          (latest.planId === (dto.planId ?? null) || latest.plan?.isDefault) &&
          startDate >= latest.startDate &&
          startDate < renewsOn
        ) {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message: `اللاعب عنده اشتراك شغال لحد ${renewsOn.toISOString().slice(0, 10)} وبيتجدد لوحده. لو قيمته هتتغير استخدم "تعديل الاشتراك" (A subscription is already running and renews by itself; use "Edit subscription" to change its fee)`,
          });
        }

        const sub = await tx.playerSubscription.create({
          data: {
            tenantId: tenantContext.tenantId,
            playerId: dto.playerId,
            planId: dto.planId,
            status: netFee === 0 ? 'ACTIVE' : 'OVERDUE',
            startDate,
            dueDate: new Date(dto.dueDate),
            renewalDate: new Date(dto.dueDate),
            feeAmount: money(dto.feeAmount),
            discountAmount: dto.discountAmount || 0,
            discountReason: dto.discountReason,
            paidAmount: 0,
            outstandingBalance: netFee,
            notes: dto.notes,
          },
          include: {
            player: { select: { firstName: true, lastName: true } },
            plan: { select: { name: true } },
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'PLAYER_SUBSCRIPTION_ENROLLED',
            resourceType: 'PlayerSubscription',
            resourceId: sub.id,
            metadata: { playerId: dto.playerId, feeAmount: netFee },
          },
          tx,
        );

        return {
          id: sub.id,
          tenantId: sub.tenantId,
          playerId: sub.playerId,
          playerName: `${sub.player.firstName} ${sub.player.lastName}`,
          planId: sub.planId,
          planName: sub.plan?.name ?? null,
          status: sub.status as any,
          startDate: sub.startDate.toISOString().slice(0, 10),
          dueDate: sub.dueDate.toISOString().slice(0, 10),
          renewalDate: sub.renewalDate ? sub.renewalDate.toISOString().slice(0, 10) : null,
          feeAmount: money(sub.feeAmount),
          discountAmount: money(sub.discountAmount),
          discountReason: sub.discountReason,
          paidAmount: money(sub.paidAmount),
          outstandingBalance: money(sub.outstandingBalance),
          lastPaymentDate: null,
          notes: sub.notes,
        };
      },
    );
  }

  /**
   * Records a collected payment for a player (membership fee, partial installment, etc.).
   * Updates ledger and synchronizes player's subscription balance in a single atomic transaction.
   */
  async recordPayment(
    tenantContext: TenantContext,
    dto: RecordPlayerPaymentRequest,
  ): Promise<FinancialTransactionItem> {
    const { item, receipt } = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      (tx) => this.recordPaymentInTx(tx, tenantContext, dto),
    );
    this.dispatchReceipt(receipt);
    return item;
  }

  /**
   * Records a player payment inside a transaction the caller owns (desk collection above, or an online payment that
   * must be marked paid in the same transaction). Returns the receipt e-mail to send after the commit (K12).
   */
  async recordPaymentInTx(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    dto: RecordPlayerPaymentRequest,
    options: { idempotencyKey?: string } = {},
  ): Promise<{ item: FinancialTransactionItem; receipt: PaymentReceiptEmail | null }> {
    let pendingReceipt: PaymentReceiptEmail | null = null;
    const player = await tx.player.findUnique({
      where: { tenantId_id: { tenantId: tenantContext.tenantId, id: dto.playerId } },
    });

    if (!player) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Player not found in this academy',
      });
    }

    const branchId =
      dto.branchId ??
      (
        await tx.playerEnrollment.findFirst({
          where: { tenantId: tenantContext.tenantId, playerId: dto.playerId },
          // An active enrollment first ('ACTIVE' is the enum's first value), the oldest of them.
          orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
          select: { branchId: true },
        })
      )?.branchId;
    if (!branchId) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'اللاعب غير مسجل في أي فرع (Player is not enrolled in any branch)',
      });
    }

    const now = new Date();
    const receiptNumber = dto.receiptNumber || generateReceiptNumber('REC', now);
    // The given subscription first, else the oldest unpaid one; anything more settles his other unpaid ones.
    const subscriptions = await tx.playerSubscription.findMany({
      where: { tenantId: tenantContext.tenantId, playerId: dto.playerId },
      orderBy: SUBSCRIPTION_ORDER,
    });
    if (dto.subscriptionId && !subscriptions.some((s) => s.id === dto.subscriptionId)) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'The subscription does not belong to this player',
      });
    }
    const parts = spreadPayment(money(dto.amount), subscriptions, dto.subscriptionId);

    // 1. Create financial transaction in ledger, in the academy's own currency (K4)
    const currency = await academyCurrency(tx, tenantContext.tenantId);
    const transaction = await tx.academyFinancialTransaction.create({
      data: {
        tenantId: tenantContext.tenantId,
        branchId,
        sessionId: dto.sessionId,
        playerId: dto.playerId,
        subscriptionId: dto.subscriptionId ?? parts[0]?.id,
        recordedByUserId: tenantContext.actorUserId,
        type: 'MEMBERSHIP_FEE',
        amount: money(dto.amount),
        currency,
        paymentMethod: dto.paymentMethod as any,
        status: 'COMPLETED',
        receiptNumber,
        referenceNumber: dto.referenceNumber,
        notes: dto.notes,
        ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
      },
      include: {
        branch: { select: { name: true } },
        player: { select: { firstName: true, lastName: true } },
        recordedByUser: { select: { name: true } },
      },
    });

    // 2. Synchronize the balances it settles
    await applyParts(tx, subscriptions, parts, now);

    await this.auditService.logEvent(
      {
        tenantId: tenantContext.tenantId,
        actorUserId: tenantContext.actorUserId,
        action: 'FINANCIAL_PAYMENT_COLLECTED',
        resourceType: 'AcademyFinancialTransaction',
        resourceId: transaction.id,
        metadata: {
          playerId: dto.playerId,
          amount: money(dto.amount),
          paymentMethod: dto.paymentMethod,
          receiptNumber,
        },
      },
      tx,
    );

    // Official payment receipt for the guardian (sent after the commit, see pendingReceipt)
    if (this.emailService) {
      try {
        const guardian = await tx.guardian.findFirst({
          where: { playerId: dto.playerId, email: { not: null } },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        });

        if (guardian?.email) {
          const academy = await tx.tenant.findUnique({
            where: { id: tenantContext.tenantId },
            select: ACADEMY_BRAND_SELECT,
          });

          pendingReceipt = {
            to: guardian.email,
            recipientName: `${guardian.firstName} ${guardian.lastName}`.trim(),
            academyName: academy?.name || 'Sportexus Academy',
            brand: academy,
            receiptNumber,
            amount: money(dto.amount),
            currency: transaction.currency,
            paymentMethod: dto.paymentMethod,
            description: dto.notes || 'Training subscription payment',
            date: now,
          };
        }
      } catch (mailErr: unknown) {
        this.logger.warn(`Failed to prepare payment receipt email: ${(mailErr as Error)?.message}`);
      }
    }

    const item: FinancialTransactionItem = {
      id: transaction.id,
      tenantId: transaction.tenantId,
      branchId: transaction.branchId,
      branchName: transaction.branch.name,
      sessionId: transaction.sessionId,
      playerId: transaction.playerId,
      playerName: `${transaction.player?.firstName} ${transaction.player?.lastName}`,
      subscriptionId: transaction.subscriptionId,
      recordedByUserId: transaction.recordedByUserId,
      recordedByName: transaction.recordedByUser.name,
      type: transaction.type as any,
      amount: money(transaction.amount),
      currency: transaction.currency,
      paymentMethod: transaction.paymentMethod as any,
      status: transaction.status as any,
      receiptNumber: transaction.receiptNumber,
      referenceNumber: transaction.referenceNumber,
      notes: transaction.notes,
      reversalReason: null,
      reversedAt: null,
      createdAt: transaction.createdAt.toISOString(),
    };
    return { item, receipt: pendingReceipt };
  }

  /**
   * Takes a reversed payment back from the subscriptions it settled: its own first, then, for what was above it, the
   * player's other paid ones, the ones after it first.
   */
  private async takeBack(
    tx: TenantTransactionClient,
    subscriptionId: string,
    amount: number,
  ): Promise<void> {
    const own = await tx.playerSubscription.findUnique({ where: { id: subscriptionId } });
    if (!own) return;
    let rest = money(amount);
    const take = async (sub: typeof own) => {
      const paid = money(sub.paidAmount);
      const taken = Math.min(rest, paid);
      const rePaid = money(paid - taken);
      // Never more than the fee still unpaid: reversing a payment made above the balance (in advance) must not
      // invent a debt.
      const unpaidFee = Math.max(0, money(sub.feeAmount) - money(sub.discountAmount) - rePaid);
      const current = money(sub.outstandingBalance);
      const reOutstanding = Math.max(current, Math.min(money(current + taken), money(unpaidFee)));
      await tx.playerSubscription.update({
        where: { id: sub.id },
        data: {
          paidAmount: rePaid,
          outstandingBalance: reOutstanding,
          status:
            reOutstanding > 0
              ? rePaid > 0
                ? 'PARTIAL'
                : 'OVERDUE'
              : sub.status === 'EXEMPT'
                ? 'EXEMPT'
                : 'ACTIVE',
        },
      });
      rest = money(rest - taken);
    };
    await take(own);
    if (rest <= 0) return;
    const others = await tx.playerSubscription.findMany({
      where: {
        tenantId: own.tenantId,
        playerId: own.playerId,
        id: { not: own.id },
        paidAmount: { gt: 0 },
      },
      orderBy: SUBSCRIPTION_ORDER,
    });
    const after = others.filter((s) => s.startDate >= own.startDate);
    for (const sub of [...after, ...others.filter((s) => s.startDate < own.startDate).reverse()]) {
      if (rest <= 0) break;
      await take(sub);
    }
  }

  /** Sends a payment receipt prepared by recordPaymentInTx; a slow or failing mail provider never affects the payment. */
  dispatchReceipt(receipt: PaymentReceiptEmail | null): void {
    if (receipt && this.emailService) {
      void this.emailService.sendPaymentReceipt(receipt).catch((mailErr: unknown) => {
        this.logger.warn(
          `Failed to dispatch payment receipt email: ${(mailErr as Error)?.message}`,
        );
      });
    }
  }

  /**
   * Reverses a financial transaction with mandatory audit reason (never silent deletion).
   */
  async reverseTransaction(
    tenantContext: TenantContext,
    transactionId: string,
    dto: ReverseTransactionRequest,
  ): Promise<FinancialTransactionItem> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const transaction = await tx.academyFinancialTransaction.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: transactionId } },
          include: {
            branch: { select: { name: true } },
            player: { select: { firstName: true, lastName: true } },
            recordedByUser: { select: { name: true } },
          },
        });

        if (!transaction) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Financial transaction not found',
          });
        }

        if (transaction.status === 'REVERSED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Transaction has already been reversed',
          });
        }

        // A player's expense he has started paying back: what he paid is reversed first, so no money is left hanging.
        if (
          transaction.type === 'SESSION_EXPENSE' &&
          transaction.chargedToPerson &&
          (await tx.academyFinancialTransaction.count({
            where: {
              tenantId: tenantContext.tenantId,
              settlesTransactionId: transactionId,
              status: 'COMPLETED',
            },
          })) > 0
        ) {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message:
              'اللاعب دفع جزء من المصروف ده: اعكس الدفعة الأول (Reverse what the player paid for this expense first)',
          });
        }

        const now = new Date();
        const updated = await tx.academyFinancialTransaction.update({
          where: { id: transactionId },
          data: {
            status: 'REVERSED',
            reversalReason: dto.reason,
            reversedAt: now,
            reversedByUserId: tenantContext.actorUserId,
          },
          include: {
            branch: { select: { name: true } },
            player: { select: { firstName: true, lastName: true } },
            recordedByUser: { select: { name: true } },
          },
        });

        // Re-adjust player subscription balance if this was a membership fee
        if (transaction.type === 'MEMBERSHIP_FEE' && transaction.subscriptionId) {
          await this.takeBack(tx, transaction.subscriptionId, money(transaction.amount));
        }

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'FINANCIAL_TRANSACTION_REVERSED',
            resourceType: 'AcademyFinancialTransaction',
            resourceId: transactionId,
            metadata: { reason: dto.reason, amount: money(transaction.amount) },
          },
          tx,
        );

        return {
          id: updated.id,
          tenantId: updated.tenantId,
          branchId: updated.branchId,
          branchName: updated.branch.name,
          sessionId: updated.sessionId,
          playerId: updated.playerId,
          playerName: updated.player
            ? `${updated.player.firstName} ${updated.player.lastName}`
            : null,
          subscriptionId: updated.subscriptionId,
          recordedByUserId: updated.recordedByUserId,
          recordedByName: updated.recordedByUser.name,
          type: updated.type as any,
          amount: money(updated.amount),
          currency: updated.currency,
          paymentMethod: updated.paymentMethod as any,
          status: updated.status as any,
          receiptNumber: updated.receiptNumber,
          referenceNumber: updated.referenceNumber,
          notes: updated.notes,
          reversalReason: updated.reversalReason,
          reversedAt: updated.reversedAt ? updated.reversedAt.toISOString() : null,
          createdAt: updated.createdAt.toISOString(),
        };
      },
    );
  }

  private mapFinancialTransaction(t: any): FinancialTransactionItem {
    return {
      id: t.id,
      tenantId: t.tenantId,
      branchId: t.branchId,
      branchName: t.branch?.name ?? null,
      sessionId: t.sessionId ?? null,
      playerId: t.playerId ?? null,
      playerName: t.player ? `${t.player.firstName} ${t.player.lastName}` : null,
      subscriptionId: t.subscriptionId ?? null,
      recordedByUserId: t.recordedByUserId,
      recordedByName: t.recordedByUser?.name ?? null,
      type: t.type as any,
      amount: money(t.amount),
      currency: t.currency,
      paymentMethod: t.paymentMethod as any,
      status: t.status as any,
      receiptNumber: t.receiptNumber ?? null,
      referenceNumber: t.referenceNumber ?? null,
      notes: t.notes ?? null,
      reversalReason: t.reversalReason ?? null,
      reversedAt: t.reversedAt
        ? t.reversedAt instanceof Date
          ? t.reversedAt.toISOString()
          : String(t.reversedAt)
        : null,
      approvedByUserId: t.approvedByUserId ?? null,
      approvedByName: t.approvedByUser?.name ?? null,
      approvedAt: t.approvedAt
        ? t.approvedAt instanceof Date
          ? t.approvedAt.toISOString()
          : String(t.approvedAt)
        : null,
      rejectionReason: t.rejectionReason ?? null,
      idempotencyKey: t.idempotencyKey ?? null,
      expenseParty: t.expenseParty ?? null,
      staffName: t.staffUser?.name ?? null,
      createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
    };
  }

  /**
   * Records an operational expense during a training session (hydration, equipment, field fee).
   * Coaches can submit expenses for sessions they are assigned to.
   * Expenses submitted by coaches enter PENDING status for separation-of-duties review.
   */
  async recordSessionExpense(
    tenantContext: TenantContext,
    sessionId: string,
    dto: RecordSessionExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    const result = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        // 1. Validate positive amount and sanitize decimal precision
        if (dto.amount <= 0 || isNaN(dto.amount) || !isFinite(dto.amount)) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Expense amount must be a positive number',
          });
        }
        const sanitizedAmount = Math.round(dto.amount * 100) / 100;

        // 2. Fetch session and its coach assignments
        const session = await tx.attendanceSession.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: sessionId } },
          include: {
            branch: { select: { name: true } },
            group: {
              include: {
                coaches: true,
              },
            },
          },
        });

        if (!session) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Attendance session not found',
          });
        }

        // 3. Verify branch constraints
        if (dto.branchId && dto.branchId !== session.branchId) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Expense branch does not match session branch',
          });
        }

        if (tenantContext.branchId && tenantContext.branchId !== session.branchId) {
          throw new ForbiddenException({
            code: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to record expenses for a different branch',
          });
        }

        // 4. Who may claim an expense for this session (see assertSessionMoneyAccess)
        assertSessionMoneyAccess(
          tenantContext,
          session,
          'You are only permitted to submit expenses for sessions you are assigned to',
        );

        // 5. Check Idempotency Key
        if (dto.idempotencyKey) {
          const existingByIdempotency = await tx.academyFinancialTransaction.findFirst({
            where: {
              tenantId: tenantContext.tenantId,
              idempotencyKey: dto.idempotencyKey,
            },
            include: {
              branch: { select: { name: true } },
              recordedByUser: { select: { name: true } },
              approvedByUser: { select: { name: true } },
            },
          });
          if (existingByIdempotency) {
            return this.mapFinancialTransaction(existingByIdempotency);
          }
        }

        // 6. Duplicate Submission Protection (same session, submitter, amount, notes within 60s)
        const sixtySecondsAgo = new Date(Date.now() - 60000);
        const duplicateExpense = await tx.academyFinancialTransaction.findFirst({
          where: {
            tenantId: tenantContext.tenantId,
            sessionId,
            recordedByUserId: tenantContext.actorUserId,
            type: 'SESSION_EXPENSE',
            amount: sanitizedAmount,
            notes: dto.notes,
            createdAt: { gte: sixtySecondsAgo },
          },
          include: {
            branch: { select: { name: true } },
            recordedByUser: { select: { name: true } },
            approvedByUser: { select: { name: true } },
          },
        });

        if (duplicateExpense) {
          return this.mapFinancialTransaction(duplicateExpense);
        }

        // 7. Determine status: claims by someone who may approve expenses (session_expenses.approve: owner, manager,
        //    accountant) are auto-approved (COMPLETED); everyone else's (branch manager, coach) wait for review (PENDING).
        const now = new Date();
        const receiptNumber = dto.receiptNumber || generateReceiptNumber('EXP', now);
        const isAutoApproved =
          Boolean(tenantContext.role) &&
          hasPermission(tenantContext.role as TenantRole, Permission.SESSION_EXPENSES_APPROVE);

        const transaction = await tx.academyFinancialTransaction.create({
          data: {
            tenantId: tenantContext.tenantId,
            branchId: session.branchId,
            sessionId,
            recordedByUserId: tenantContext.actorUserId,
            type: 'SESSION_EXPENSE',
            amount: sanitizedAmount,
            currency: await academyCurrency(tx, tenantContext.tenantId),
            paymentMethod: dto.paymentMethod as any,
            status: isAutoApproved ? 'COMPLETED' : 'PENDING',
            approvedByUserId: isAutoApproved ? tenantContext.actorUserId : null,
            approvedAt: isAutoApproved ? now : null,
            receiptNumber,
            notes: dto.notes,
            idempotencyKey: dto.idempotencyKey || null,
          },
          include: {
            branch: { select: { name: true } },
            recordedByUser: { select: { name: true } },
            approvedByUser: { select: { name: true } },
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: isAutoApproved ? 'SESSION_EXPENSE_APPROVED' : 'SESSION_EXPENSE_SUBMITTED',
            resourceType: 'AcademyFinancialTransaction',
            resourceId: transaction.id,
            metadata: {
              sessionId,
              amount: sanitizedAmount,
              status: transaction.status,
              reason: dto.notes,
              idempotencyKey: dto.idempotencyKey,
            },
          },
          tx,
        );

        return this.mapFinancialTransaction(transaction);
      },
    );

    // Dispatch expense approval notification to Academy managers if submitted by coach
    if (result.status === 'PENDING' && this.notificationsService) {
      try {
        const notifService = this.notificationsService;
        const managers = await this.prisma.withTenantTransaction(
          { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
          (tx) =>
            tx.tenantMembership.findMany({
              where: {
                tenantId: tenantContext.tenantId,
                // Money is the owner's (owner decision 2026-11-24).
                role: 'OWNER',
                status: 'ACTIVE',
              },
              select: { userId: true },
            }),
        );

        for (const m of managers) {
          await notifService.createNotification({
            userId: m.userId,
            senderUserId: tenantContext.actorUserId,
            tenantId: tenantContext.tenantId,
            type: 'EXPENSE_APPROVAL',
            title: 'طلب اعتماد مصروف تدريبي جديد',
            body: `تم تقديم طلب مصروف تدريبي بقيمة ${result.amount} ${result.currency} بانتظار المراجعة والاعتماد.`,
            href: '/finance',
          });
        }
      } catch {
        // Notification dispatch failures should not fail transaction
      }
    }

    return result;
  }

  /**
   * Approves a pending session expense. Enforces separation of duties (no self-approval for non-owners).
   */
  async approveSessionExpense(
    tenantContext: TenantContext,
    transactionId: string,
    dto?: ApproveExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    const result = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const transaction = await tx.academyFinancialTransaction.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: transactionId } },
          include: {
            branch: { select: { name: true } },
            recordedByUser: { select: { name: true } },
          },
        });

        if (!transaction || transaction.type !== 'SESSION_EXPENSE') {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Session expense not found',
          });
        }

        if (transaction.status === 'COMPLETED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Expense has already been approved',
          });
        }

        if (transaction.status === 'REVERSED' || transaction.status === 'REJECTED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: `Cannot approve an expense that is already ${transaction.status.toLowerCase()}`,
          });
        }

        // Enforce separation of duties: non-owner staff cannot approve their own expenses
        if (
          transaction.recordedByUserId === tenantContext.actorUserId &&
          tenantContext.role !== 'OWNER'
        ) {
          throw new ForbiddenException({
            code: ErrorCode.FORBIDDEN,
            message: 'Separation of duties: you cannot approve your own submitted expense',
          });
        }

        const now = new Date();
        const updated = await tx.academyFinancialTransaction.update({
          where: { id: transactionId },
          data: {
            status: 'COMPLETED',
            approvedByUserId: tenantContext.actorUserId,
            approvedAt: now,
            notes: dto?.notes
              ? `${transaction.notes ? transaction.notes + ' | ' : ''}Approval note: ${dto.notes}`
              : transaction.notes,
          },
          include: {
            branch: { select: { name: true } },
            recordedByUser: { select: { name: true } },
            approvedByUser: { select: { name: true } },
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'SESSION_EXPENSE_APPROVED',
            resourceType: 'AcademyFinancialTransaction',
            resourceId: transactionId,
            metadata: {
              amount: money(transaction.amount),
              sessionId: transaction.sessionId,
              submitterUserId: transaction.recordedByUserId,
              approvedByUserId: tenantContext.actorUserId,
            },
          },
          tx,
        );

        return this.mapFinancialTransaction(updated);
      },
    );

    // Notify coach submitter upon expense approval
    if (this.notificationsService && result.recordedByUserId) {
      try {
        const notifService = this.notificationsService;
        await notifService.createNotification({
          userId: result.recordedByUserId,
          senderUserId: tenantContext.actorUserId,
          tenantId: tenantContext.tenantId,
          type: 'EXPENSE_APPROVAL',
          ...accountNotifications.approved({
            amount: result.amount,
            currency: result.currency,
            notes: result.notes ?? '',
          }),
          href: '/account/statement',
        });
      } catch {
        // Notification failure should not fail response
      }
    }

    return result;
  }

  /**
   * Rejects a pending session expense with mandatory reason.
   */
  async rejectSessionExpense(
    tenantContext: TenantContext,
    transactionId: string,
    dto: RejectExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    const result = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const transaction = await tx.academyFinancialTransaction.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: transactionId } },
          include: {
            branch: { select: { name: true } },
            recordedByUser: { select: { name: true } },
          },
        });

        if (!transaction || transaction.type !== 'SESSION_EXPENSE') {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Session expense not found',
          });
        }

        if (transaction.status === 'REJECTED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Expense has already been rejected',
          });
        }

        if (transaction.status === 'REVERSED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Cannot reject an expense that was reversed',
          });
        }

        // An approved expense is already counted, and may be partly paid back: it is reversed, not rejected.
        if (transaction.status === 'COMPLETED') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'An approved expense is reversed, not rejected',
          });
        }

        const updated = await tx.academyFinancialTransaction.update({
          where: { id: transactionId },
          data: {
            status: 'REJECTED',
            rejectionReason: dto.reason,
          },
          include: {
            branch: { select: { name: true } },
            recordedByUser: { select: { name: true } },
            approvedByUser: { select: { name: true } },
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'SESSION_EXPENSE_REJECTED',
            resourceType: 'AcademyFinancialTransaction',
            resourceId: transactionId,
            metadata: {
              amount: money(transaction.amount),
              sessionId: transaction.sessionId,
              rejectionReason: dto.reason,
              rejectedByUserId: tenantContext.actorUserId,
            },
          },
          tx,
        );

        return this.mapFinancialTransaction(updated);
      },
    );

    // Notify coach submitter upon expense rejection
    if (this.notificationsService && result.recordedByUserId) {
      try {
        const notifService = this.notificationsService;
        await notifService.createNotification({
          userId: result.recordedByUserId,
          senderUserId: tenantContext.actorUserId,
          tenantId: tenantContext.tenantId,
          type: 'EXPENSE_APPROVAL',
          ...accountNotifications.rejected({
            amount: result.amount,
            currency: result.currency,
            reason: dto.reason,
          }),
          href: '/account/statement',
        });
      } catch {
        // Notification failure should not fail response
      }
    }

    return result;
  }

  /**
   * Retrieves cashier reconciliation breakdown for a training session.
   */
  async getSessionCashierSummary(
    tenantContext: TenantContext,
    sessionId: string,
  ): Promise<SessionCashierSummary> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const session = await tx.attendanceSession.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: sessionId } },
          include: {
            branch: { select: { name: true } },
            records: true,
            group: {
              include: {
                coaches: true,
              },
            },
            cashierClosing: { include: { closedByUser: { select: { name: true } } } },
          },
        });

        if (!session) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'Attendance session not found',
          });
        }

        // Who may see this session's cashier (see assertSessionMoneyAccess)
        assertSessionMoneyAccess(
          tenantContext,
          session,
          'You are only permitted to view cashier summary for sessions you are assigned to',
        );

        // Transactions recorded for this session (all statuses for visibility)
        const transactions = await tx.academyFinancialTransaction.findMany({
          where: {
            tenantId: tenantContext.tenantId,
            sessionId,
          },
          include: {
            branch: { select: { name: true } },
            player: { select: { firstName: true, lastName: true } },
            recordedByUser: { select: { name: true } },
            approvedByUser: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
        });

        const totalAttendees = session.records.filter(
          (r) => r.status === 'PRESENT' || r.status === 'LATE',
        ).length;
        const totalAbsent = session.records.filter((r) => r.status === 'ABSENT').length;
        const totalLate = session.records.filter((r) => r.status === 'LATE').length;

        // Player IDs in this session
        const playerIds = session.records.map((r) => r.playerId);
        const playerSubs = await tx.playerSubscription.findMany({
          where: {
            tenantId: tenantContext.tenantId,
            playerId: { in: playerIds },
          },
        });

        // Players, not subscriptions: a player has one per month.
        const owing = [...groupByPlayer(playerSubs).values()].map(
          (subs) => summarizeSubscriptions(subs).outstanding > 0,
        );
        const totalOverdueSubscribers = owing.filter(Boolean).length;
        const totalActiveSubscribers = owing.length - totalOverdueSubscribers;

        let totalCashCollected = 0;
        let totalElectronicCollected = 0;
        let totalExpenses = 0;

        for (const t of transactions) {
          // ONLY COMPLETED transactions affect cash balances
          if (t.status === 'COMPLETED') {
            if (t.type === 'MEMBERSHIP_FEE' || t.type === 'REGISTRATION_FEE') {
              if (t.paymentMethod === 'CASH') {
                totalCashCollected += money(t.amount);
              } else {
                totalElectronicCollected += money(t.amount);
              }
            } else if (t.type === 'SESSION_EXPENSE') {
              totalExpenses += money(t.amount);
            }
          }
        }

        const netCashMovement = totalCashCollected - totalExpenses;

        return {
          sessionId: session.id,
          branchId: session.branchId,
          groupName: session.groupName,
          sessionDate: session.sessionDate.toISOString().slice(0, 10),
          startTime: session.startTime,
          endTime: session.endTime,
          status: session.status,
          totalAttendees,
          totalAbsent,
          totalLate,
          totalActiveSubscribers,
          totalOverdueSubscribers,
          totalCashCollected,
          totalElectronicCollected,
          totalExpenses,
          netCashMovement,
          isReconciled: Boolean(session.cashierClosing?.isReconciled),
          reconciledAt: session.cashierClosing?.reconciledAt
            ? session.cashierClosing.reconciledAt.toISOString()
            : null,
          closedByUserName: session.cashierClosing?.closedByUser?.name ?? null,
          notes: session.cashierClosing?.notes ?? null,
          transactions: transactions.map((t) => this.mapFinancialTransaction(t)),
        };
      },
    );
  }

  /**
   * Reconciles and formally closes cashier for a training session.
   */
  async closeSessionCashier(
    tenantContext: TenantContext,
    sessionId: string,
    dto: CloseSessionCashierRequest,
  ): Promise<SessionCashierSummary> {
    const summary = await this.getSessionCashierSummary(tenantContext, sessionId);

    // K8: a closed cashier is final. Closing again used to overwrite the reconciled totals and the closer.
    if (summary.isReconciled) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'This session cashier is already closed',
      });
    }

    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        // create (not upsert): the unique session_id also refuses a concurrent second close.
        await tx.sessionCashierClosing.create({
          data: {
            tenantId: tenantContext.tenantId,
            branchId: summary.branchId,
            sessionId,
            closedByUserId: tenantContext.actorUserId,
            totalAttendees: summary.totalAttendees,
            totalAbsent: summary.totalAbsent,
            totalLate: summary.totalLate,
            totalActiveSubscribers: summary.totalActiveSubscribers,
            totalOverdueSubscribers: summary.totalOverdueSubscribers,
            totalCashCollected: money(summary.totalCashCollected),
            totalElectronicCollected: money(summary.totalElectronicCollected),
            totalExpenses: money(summary.totalExpenses),
            netCashMovement: money(summary.netCashMovement),
            isReconciled: true,
            notes: dto.notes,
          },
        });

        await this.auditService.logEvent(
          {
            tenantId: tenantContext.tenantId,
            actorUserId: tenantContext.actorUserId,
            action: 'SESSION_CASHIER_CLOSED',
            resourceType: 'SessionCashierClosing',
            resourceId: sessionId,
            metadata: {
              sessionId,
              netCashMovement: money(summary.netCashMovement),
              totalExpenses: money(summary.totalExpenses),
              totalCashCollected: money(summary.totalCashCollected),
            },
          },
          tx,
        );

        return this.getSessionCashierSummary(tenantContext, sessionId);
      },
    );
  }

  /**
   * Retrieves complete financial metrics for Academy management dashboard.
   */
  async getDashboardMetrics(
    tenantContext: TenantContext,
    branchId?: string,
  ): Promise<AcademyFinancialDashboardMetrics> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const now = new Date();
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        const where: Record<string, any> = {
          tenantId: tenantContext.tenantId,
          status: 'COMPLETED',
        };
        if (branchId) where.branchId = branchId;

        const latest = await tx.academyFinancialTransaction.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: 15,
          include: {
            branch: { select: { name: true } },
            player: { select: { firstName: true, lastName: true } },
            recordedByUser: { select: { name: true } },
            staffUser: { select: { name: true } },
          },
        });

        // Every total in one statement: an academy's transactions only grow, so they are added up by the database.
        // By branch name, the branch with the latest payment first.
        const totals = await tx.$queryRaw<FinanceTotalsRow[]>`
          SELECT b.name AS branch_name,
                 t.payment_method::text AS payment_method,
                 (t.type IN ('SESSION_EXPENSE', 'STAFF_PAYMENT')) AS is_expense,
                 CASE t.type
                   WHEN 'STAFF_PAYMENT' THEN 'SALARY'
                   WHEN 'SESSION_EXPENSE' THEN COALESCE(t.expense_party::text, 'GENERAL')
                 END AS category,
                 SUM(t.amount) AS total,
                 SUM(t.amount) FILTER (WHERE t.created_at >= ${startOfDay}) AS today,
                 SUM(t.amount) FILTER (WHERE t.session_id IS NOT NULL) AS at_sessions,
                 SUM(t.amount) FILTER (WHERE t.created_at >= ${startOfMonth}) AS this_month
          FROM academy_financial_transactions t
          JOIN branches b ON b.tenant_id = t.tenant_id AND b.id = t.branch_id
          WHERE t.tenant_id = ${tenantContext.tenantId}::uuid
            AND t.status = 'COMPLETED'
            AND t.type IN (
              'MEMBERSHIP_FEE', 'REGISTRATION_FEE', 'EXPENSE_REPAYMENT', 'SESSION_EXPENSE', 'STAFF_PAYMENT'
            )
            AND (${branchId ?? null}::uuid IS NULL OR t.branch_id = ${branchId ?? null}::uuid)
          GROUP BY 1, 2, 3, 4
          ORDER BY MAX(t.created_at) DESC`;

        let todayCollections = 0;
        let sessionCollections = 0;
        let monthlyRevenue = 0;
        let monthlyExpenses = 0;
        const branchRevenue: Record<string, number> = {};
        const expensesByCategory: Record<string, number> = {};
        const paymentMethodBreakdown: Record<string, number> = {
          CASH: 0,
          CARD: 0,
          BANK_TRANSFER: 0,
          POS: 0,
          ONLINE: 0,
        };
        for (const row of totals) {
          const total = money(row.total);
          if (row.is_expense) {
            // The month's money out against the month's money in (it used to be every expense ever recorded).
            monthlyExpenses = money(monthlyExpenses + money(row.this_month));
            const category = row.category ?? 'GENERAL';
            expensesByCategory[category] = money((expensesByCategory[category] ?? 0) + total);
            continue;
          }
          todayCollections = money(todayCollections + money(row.today));
          sessionCollections = money(sessionCollections + money(row.at_sessions));
          monthlyRevenue = money(monthlyRevenue + money(row.this_month));
          branchRevenue[row.branch_name] = money((branchRevenue[row.branch_name] ?? 0) + total);
          paymentMethodBreakdown[row.payment_method] = money(
            (paymentMethodBreakdown[row.payment_method] ?? 0) + total,
          );
        }

        await renewSubscriptions(tx, tenantContext.tenantId);
        const balances = await tx.playerSubscription.groupBy({
          by: ['status'],
          where: { tenantId: tenantContext.tenantId },
          _sum: { outstandingBalance: true },
          _count: { _all: true },
        });
        const outstandingPlayerBalances = balances.reduce(
          (acc, b) => money(acc + money(b._sum.outstandingBalance)),
          0,
        );
        const overdueSubscriptionsCount = balances
          .filter((b) => b.status === 'OVERDUE' || b.status === 'PARTIAL')
          .reduce((n, b) => n + b._count._all, 0);

        const netCashMovement = money(monthlyRevenue - monthlyExpenses);

        return {
          todayCollections,
          sessionCollections,
          monthlyRevenue,
          outstandingPlayerBalances,
          overdueSubscriptionsCount,
          netCashMovement,
          branchRevenue,
          expensesByCategory,
          paymentMethodBreakdown,
          recentTransactions: latest.map((t) => this.mapFinancialTransaction(t)),
        };
      },
    );
  }
}

type AmountColumn = { toNumber: () => number } | null;

/** The finance dashboard's totals of one branch name, payment method and kind (income or expense). */
interface FinanceTotalsRow {
  branch_name: string;
  payment_method: string;
  is_expense: boolean;
  category?: string | null;
  total: AmountColumn;
  today: AmountColumn;
  at_sessions: AmountColumn;
  this_month: AmountColumn;
}

/**
 * Who may see or claim money for a training session (cashier summary, expense claims): the OWNER, for any session of
 * the academy (owner decision 2026-11-24: money is the owner's; the admin and coaches no longer hold these permissions).
 * The permission itself (session_expenses.read / .create) is checked by PermissionsGuard before this.
 */
function assertSessionMoneyAccess(
  tenantContext: TenantContext,
  _session: {
    branchId: string;
    coachUserId: string | null;
    group?: { coaches: Array<{ coachUserId: string }> } | null;
  },
  message: string,
): void {
  if (tenantContext.role === 'OWNER') return;
  // Platform staff see an academy's money (owner decision 2026-11-28); writing it is refused by PermissionsGuard.
  if (tenantContext.platformView) return;
  throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message });
}

/**
 * K4 (owner decision 2026-11-16): money is recorded in the academy's own currency (`tenants.currency`, default EGP),
 * never a fixed one. Read under the caller's tenant context.
 */
export async function academyCurrency(
  tx: {
    tenant: {
      findUnique: (args: {
        where: { id: string };
        select: { currency: true };
      }) => Promise<{ currency: string } | null>;
    };
  },
  tenantId: string,
): Promise<string> {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { currency: true },
  });
  return tenant?.currency ?? 'EGP';
}

const RECEIPT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base 32

/**
 * K11: receipt / expense numbers. They used to be 4 random digits per year (REC-2026-1234), so collisions were likely
 * and nothing prevented them. Now: prefix, UTC date and 8 Crockford base-32 characters from a CSPRNG (40 bits), e.g.
 * REC-20261116-7K3M9QX2; the database enforces one number per academy (unique index), so a manual duplicate is a 409.
 */
export function generateReceiptNumber(prefix: 'REC' | 'EXP', now = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  let code = '';
  for (const byte of crypto.randomBytes(8)) code += RECEIPT_CODE_ALPHABET[byte & 31];
  return `${prefix}-${date}-${code}`;
}
