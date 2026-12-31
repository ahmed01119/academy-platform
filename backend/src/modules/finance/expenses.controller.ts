import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApproveExpenseRequestSchema,
  ExpenseQuerySchema,
  PayStaffRequestSchema,
  Permission,
  RecordExpenseRequestSchema,
  RejectExpenseRequestSchema,
  RepayExpenseRequestSchema,
  SetStaffSalaryRequestSchema,
  StatementQuerySchema,
  UuidParamSchema,
  VoidStaffEntryRequestSchema,
  type TenantContext,
} from '@academy/shared';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/guards/require-permissions.decorator';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { ExpensesService } from './expenses.service';
import { StaffAccountsService } from './staff-accounts.service';

const contextOf = (req: Request) =>
  (req as Request & { tenantContext: TenantContext }).tenantContext;

/** Expenses, what players owe for them, and staff accounts (owner decisions 2026-12-31). */
@Controller('finance')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard, CsrfGuard)
export class ExpensesController {
  constructor(
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(StaffAccountsService) private readonly accounts: StaffAccountsService,
  ) {}

  @Post('expenses')
  @RequirePermissions(Permission.EXPENSES_RECORD)
  @HttpCode(HttpStatus.CREATED)
  recordExpense(@Body() body: unknown, @Req() req: Request) {
    return this.expenses.record(contextOf(req), RecordExpenseRequestSchema.parse(body));
  }

  @Get('expenses')
  @RequirePermissions(Permission.PAYMENTS_READ)
  listExpenses(@Query() query: unknown, @Req() req: Request) {
    return this.expenses.list(contextOf(req), ExpenseQuerySchema.parse(query));
  }

  @Post('expenses/:id/approve')
  @RequirePermissions(Permission.SESSION_EXPENSES_APPROVE)
  approveExpense(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const dto = ApproveExpenseRequestSchema.parse(body || {});
    return this.expenses.approve(contextOf(req), UuidParamSchema.parse(id), dto);
  }

  @Post('expenses/:id/reject')
  @RequirePermissions(Permission.SESSION_EXPENSES_APPROVE)
  rejectExpense(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const dto = RejectExpenseRequestSchema.parse(body);
    return this.expenses.reject(contextOf(req), UuidParamSchema.parse(id), dto);
  }

  /** The owner and the admins, who also record subscriptions on quick attendance. */
  @Post('expenses/:id/repay')
  @RequirePermissions(Permission.PAYMENTS_QUICK_RECORD)
  @HttpCode(HttpStatus.CREATED)
  repayExpense(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const dto = RepayExpenseRequestSchema.parse(body);
    return this.expenses.repay(contextOf(req), UuidParamSchema.parse(id), dto);
  }

  @Get('players/:playerId/charges')
  @RequirePermissions(Permission.PAYMENTS_QUICK_RECORD)
  playerCharges(@Param('playerId') id: string, @Req() req: Request) {
    return this.expenses.playerCharges(contextOf(req), UuidParamSchema.parse(id));
  }

  /** The caller's own account; every member of the academy has one. */
  @Get('my-account')
  myAccount(@Query() query: unknown, @Req() req: Request) {
    return this.accounts.mine(contextOf(req), StatementQuerySchema.parse(query));
  }

  @Get('staff-accounts')
  @RequirePermissions(Permission.PAYMENTS_READ)
  listStaffAccounts(@Req() req: Request) {
    return this.accounts.list(contextOf(req));
  }

  @Get('staff-accounts/:userId/statement')
  @RequirePermissions(Permission.PAYMENTS_READ)
  staffStatement(@Param('userId') id: string, @Query() query: unknown, @Req() req: Request) {
    const period = StatementQuerySchema.parse(query);
    return this.accounts.statement(contextOf(req), UuidParamSchema.parse(id), period);
  }

  @Put('staff-accounts/:userId/salary')
  @RequirePermissions(Permission.STAFF_ACCOUNTS_MANAGE)
  setSalary(@Param('userId') id: string, @Body() body: unknown, @Req() req: Request) {
    const dto = SetStaffSalaryRequestSchema.parse(body);
    return this.accounts.setSalary(contextOf(req), UuidParamSchema.parse(id), dto);
  }

  @Post('staff-accounts/:userId/pay')
  @RequirePermissions(Permission.STAFF_ACCOUNTS_MANAGE)
  @HttpCode(HttpStatus.CREATED)
  payStaff(@Param('userId') id: string, @Body() body: unknown, @Req() req: Request) {
    const dto = PayStaffRequestSchema.parse(body);
    return this.accounts.pay(contextOf(req), UuidParamSchema.parse(id), dto);
  }

  @Post('staff-accounts/entries/:id/void')
  @RequirePermissions(Permission.STAFF_ACCOUNTS_MANAGE)
  @HttpCode(HttpStatus.OK)
  voidEntry(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const dto = VoidStaffEntryRequestSchema.parse(body);
    return this.accounts.voidEntry(contextOf(req), UuidParamSchema.parse(id), dto);
  }
}
