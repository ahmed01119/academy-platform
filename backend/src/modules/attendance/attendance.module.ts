import { Module } from '@nestjs/common';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { AttendanceRosterService } from './attendance-roster.service';
import { AttendanceTodayService } from './attendance-today.service';
import { QuickAttendanceService } from './quick-attendance.service';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PlayersModule } from '../players/players.module';
import { GroupsModule } from '../groups/groups.module';

@Module({
  imports: [AuditModule, AuthModule, PlayersModule, GroupsModule],
  controllers: [AttendanceController],
  providers: [
    AttendanceService,
    AttendanceRosterService,
    AttendanceTodayService,
    QuickAttendanceService,
  ],
  exports: [AttendanceService, AttendanceRosterService],
})
export class AttendanceModule {}
