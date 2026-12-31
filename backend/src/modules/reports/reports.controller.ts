import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  AcademyReportQuerySchema,
  AtRiskPlayersQuerySchema,
  Permission,
  type TenantContext,
} from '@academy/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { RequirePermissions } from '../auth/guards/require-permissions.decorator';
import { AtRiskPlayersService } from './at-risk-players.service';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard, CsrfGuard)
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reportsService: ReportsService,
    @Inject(AtRiskPlayersService) private readonly atRiskPlayers: AtRiskPlayersService,
  ) {}

  /** Groups, sessions and attendance per branch for a day, week or month vs the period before (2026-11-28). */
  @Get('academy')
  @RequirePermissions(Permission.REPORTS_READ)
  async getAcademyReport(@Query() query: unknown, @Req() req: Request) {
    const parsed = AcademyReportQuerySchema.parse(query);
    const tenantContext = (req as Request & { tenantContext: TenantContext }).tenantContext;
    return this.reportsService.getAcademyReport(tenantContext, parsed);
  }

  /** Players likely to leave: several absences in a row, or a subscription unpaid for long (2026-12-31). */
  @Get('at-risk-players')
  @RequirePermissions(Permission.REPORTS_READ)
  async getAtRiskPlayers(@Query() query: unknown, @Req() req: Request) {
    const parsed = AtRiskPlayersQuerySchema.parse(query);
    const tenantContext = (req as Request & { tenantContext: TenantContext }).tenantContext;
    return this.atRiskPlayers.list(tenantContext, parsed);
  }
}
