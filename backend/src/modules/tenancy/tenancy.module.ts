import { Module } from '@nestjs/common';
import { TenancyController } from './tenancy.controller';
import { AcademyLogoController } from './academy-logo.controller';
import { TenancyService } from './tenancy.service';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [TenancyController, AcademyLogoController],
  providers: [TenancyService],
  exports: [TenancyService],
})
export class TenancyModule {}
