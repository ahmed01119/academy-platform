import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { WeeklyReportJob } from './weekly-report.job';

@Module({
  imports: [AuthModule, EmailModule],
  controllers: [ReportsController],
  providers: [ReportsService, WeeklyReportJob],
})
export class ReportsModule {}
