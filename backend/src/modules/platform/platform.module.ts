import { Module } from '@nestjs/common';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';
import { PlatformMetricsService } from './platform-metrics.service';
import { PlatformDashboardService } from './platform-dashboard.service';
import { DatabaseModule } from '../database/database.module';
import { AuditModule } from '../audit/audit.module';
import { HealthModule } from '../health/health.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ApplicationReplyController } from './application-reply.controller';
import { ApplicationReplyService } from './application-reply.service';
import { AnnouncementsController } from './announcements.controller';
import { AnnouncementsService } from './announcements.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [DatabaseModule, AuditModule, HealthModule, NotificationsModule, AuthModule],
  controllers: [PlatformController, ApplicationReplyController, AnnouncementsController],
  providers: [
    PlatformService,
    PlatformMetricsService,
    PlatformDashboardService,
    ApplicationReplyService,
    AnnouncementsService,
  ],
  exports: [PlatformService, PlatformMetricsService],
})
export class PlatformModule {}
