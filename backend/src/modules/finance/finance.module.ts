import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { FinancePlansService } from './finance-plans.service';
import { SubscriptionSettingsService } from './subscription-settings.service';
import { SubscriptionRenewalJob } from './subscription-renewal.job';
import { DatabaseModule } from '../database/database.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [DatabaseModule, AuditModule, NotificationsModule],
  controllers: [FinanceController],
  providers: [
    FinanceService,
    FinancePlansService,
    SubscriptionSettingsService,
    SubscriptionRenewalJob,
  ],
  exports: [FinanceService, FinancePlansService, SubscriptionSettingsService],
})
export class FinanceModule {}
