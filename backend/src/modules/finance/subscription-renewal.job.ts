import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { renewSubscriptions } from './subscription-renewal';

const TICK_MS = 60 * 60 * 1000;
const FIRST_RUN_MS = 60 * 1000;

/**
 * Renews player subscriptions every hour (owner decision 2026-12-30), so a new month shows in the players' portal and
 * the reports even when nobody opens a finance or attendance screen. Disabled in tests and with
 * SUBSCRIPTION_RENEWAL=off (the screens still renew before reading balances).
 */
@Injectable()
export class SubscriptionRenewalJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SubscriptionRenewalJob.name);
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.VITEST ||
      process.env.SUBSCRIPTION_RENEWAL === 'off'
    ) {
      return;
    }
    this.timers = [
      setTimeout(() => void this.tick(), FIRST_RUN_MS),
      setInterval(() => void this.tick(), TICK_MS),
    ];
    for (const t of this.timers) t.unref?.();
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  /** One pass over the active academies. Returns how many periods were added. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let added = 0;
    try {
      // The active academies and an owner to act as (the runtime role cannot list academies itself).
      const owners = await this.prisma.$queryRaw<
        Array<{ tenant_id: string; user_id: string }>
      >`SELECT tenant_id, user_id FROM public.weekly_report_recipients()`;
      for (const [tenantId, actorUserId] of new Map(owners.map((o) => [o.tenant_id, o.user_id]))) {
        try {
          added += await this.prisma.withTenantTransaction({ tenantId, actorUserId }, (tx) =>
            renewSubscriptions(tx, tenantId),
          );
        } catch (err) {
          this.logger.error(
            `Subscription renewal for academy ${tenantId} failed: ${(err as Error).message}`,
          );
        }
      }
      if (added > 0) this.logger.log(`${added} subscription period(s) added`);
    } catch (err) {
      this.logger.error(`Subscription renewal pass failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
    return added;
  }
}
