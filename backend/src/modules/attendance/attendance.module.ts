import { Module } from '@nestjs/common';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { AttendanceRosterService } from './attendance-roster.service';
import { AttendanceTodayService } from './attendance-today.service';
import { QuickAttendanceService } from './quick-attendance.service';
import { AttendanceChangeRequestService } from './attendance-change-request.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PlayersModule } from '../players/players.module';
import { GroupsModule } from '../groups/groups.module';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [
    AuditModule,
    AuthModule,
    PlayersModule,
    GroupsModule,
    NotificationsModule,
    FinanceModule,
  ],
  controllers: [AttendanceController],
  providers: [
    AttendanceService,
    AttendanceRosterService,
    AttendanceTodayService,
    QuickAttendanceService,
    AttendanceChangeRequestService,
  ],
  exports: [AttendanceService, AttendanceRosterService],
})
export class AttendanceModule {}
