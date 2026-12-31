import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { AtRiskPlayersService } from './at-risk-players.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { WeeklyReportJob } from './weekly-report.job';

@Module({
  imports: [AuthModule, EmailModule],
  controllers: [ReportsController],
  providers: [ReportsService, AtRiskPlayersService, WeeklyReportJob],
})
export class ReportsModule {}
