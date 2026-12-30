import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import {
  PrismaClient,
  withTenantTransaction,
  withAuthLookupTransaction,
  withPlatformAdminTransaction,
  withPortalUserTransaction,
  withPaymentWebhookTransaction,
  type TenantTransactionOptions,
  type TenantTransactionClient,
  type AuthLookupOptions,
  type PlatformAdminTransactionOptions,
  type PortalUserTransactionOptions,
} from '@academy/database';
import { databaseUrlWithPool } from './database-pool';
import { assertRuntimeDatabaseRole } from './runtime-role-guard';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  private readonly openTransaction = new AsyncLocalStorage<boolean>();

  constructor() {
    const url = databaseUrlWithPool(process.env.DATABASE_URL, process.env.DATABASE_POOL_SIZE);
    super(url ? { datasourceUrl: url } : undefined);
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // S3: refuse an RLS-bypassing database role in production (warning elsewhere).
    await assertRuntimeDatabaseRole(this, process.env.NODE_ENV);
  }

  /** After the HTTP server has closed, so the requests still being answered at a deploy can finish. */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Development aid: warns when a transaction is opened inside another one. The inner one needs a second connection
   * while the first is held, so enough requests at the same moment take every connection and all wait for each other
   * (found 2026-12-30: 200 payments together stopped the API for 10 seconds). Pass the open `tx` on instead.
   */
  private single<T>(run: () => Promise<T>): Promise<T> {
    if (process.env.NODE_ENV === 'production') return run();
    if (this.openTransaction.getStore()) {
      const at = new Error().stack?.split('\n').slice(3, 7).join('\n');
      new Logger(PrismaService.name).warn(`Transaction opened inside another transaction:\n${at}`);
    }
    return this.openTransaction.run(true, run);
  }

  /**
   * Runs tenant-scoped queries within an isolated transaction with app.tenant_id set.
   * Fail-closed: Throws an error if tenantId is missing or invalid.
   */
  async withTenantTransaction<T>(
    options: TenantTransactionOptions | string,
    callback: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.single(() => withTenantTransaction(this, options, callback));
  }

  /**
   * Runs discovery or invitation lookup queries within a controlled auth context.
   */
  async withAuthLookupTransaction<T>(
    options: AuthLookupOptions,
    callback: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.single(() => withAuthLookupTransaction(this, options, callback));
  }

  /**
   * Runs platform management queries under Platform Super Admin context.
   */
  async withPlatformAdminTransaction<T>(
    options: PlatformAdminTransactionOptions,
    callback: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.single(() => withPlatformAdminTransaction(this, options, callback));
  }

  /**
   * Runs the payment provider's webhook lookup (signature already verified). See withPaymentWebhookTransaction.
   */
  async withPaymentWebhookTransaction<T>(
    callback: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.single(() => withPaymentWebhookTransaction(this, callback));
  }

  /**
   * Runs player/guardian self-service queries with user identity bound for RLS.
   */
  async withPortalUserTransaction<T>(
    options: PortalUserTransactionOptions,
    callback: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.single(() => withPortalUserTransaction(this, options, callback));
  }
}
