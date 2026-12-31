import { Module, Global } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';
import { FamilyNotificationsService } from './family-notifications.service';
import { FamilyNotificationsJob } from './family-notifications.job';
import { DatabaseModule } from '../database/database.module';

@Global()
@Module({
  imports: [DatabaseModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    PushService,
    FamilyNotificationsService,
    FamilyNotificationsJob,
  ],
  exports: [NotificationsService, FamilyNotificationsService],
})
export class NotificationsModule {}
