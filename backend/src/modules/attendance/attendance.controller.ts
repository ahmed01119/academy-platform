import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AttendanceService } from './attendance.service';
import { AttendanceTodayService } from './attendance-today.service';
import { QuickAttendanceService } from './quick-attendance.service';
import { AttendanceChangeRequestService } from './attendance-change-request.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { RequirePermissions } from '../auth/guards/require-permissions.decorator';
import {
  AttendanceCorrectionSchema,
  AttendanceMutationSchema,
  AttendanceReportQuerySchema,
  BulkAttendanceSubmissionSchema,
  CreateAttendanceSessionSchema,
  GenerateQrRequestSchema,
  Permission,
  QrCheckInRequestSchema,
  ScanPlayerQrRequestSchema,
  OfflineAttendanceBatchSyncRequestSchema,
  QuickAddPlayerRequestSchema,
  QuickScanRequestSchema,
  CreateAttendanceChangeRequestSchema,
  AttendanceChangeRequestQuerySchema,
  DecideAttendanceChangeRequestSchema,
  QuickAttendanceFinishRequestSchema,
  QuickPaymentRequestSchema,
  QuickSubscriptionRequestSchema,
  SessionQuerySchema,
  StartTimetableSessionRequestSchema,
  UuidParamSchema,
  type AttendanceCorrection,
  type AttendanceMutation,
  type BulkAttendanceSubmission,
  type CreateAttendanceSession,
  type GenerateQrRequest,
  type QrCheckInRequest,
  type ScanPlayerQrRequest,
  type OfflineAttendanceBatchSyncRequest,
  type TenantContext,
} from '@academy/shared';

@Controller('attendance')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard, CsrfGuard)
export class AttendanceController {
  constructor(
    @Inject(AttendanceService) private readonly attendanceService: AttendanceService,
    @Inject(AttendanceTodayService) private readonly todayService: AttendanceTodayService,
    @Inject(QuickAttendanceService) private readonly quickService: QuickAttendanceService,
    @Inject(AttendanceChangeRequestService)
    private readonly changeRequests: AttendanceChangeRequestService,
  ) {}

  /** A player card scanned on the quick attendance screen (QR merged into it, owner decision 2026-12-28). */
  @Post('quick/scan')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async quickScan(@Body() body: unknown, @Req() req: Request) {
    const dto = QuickScanRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.quickService.scan(tenantContext, dto);
  }

  /** Change requests for closed sessions: the coach or the admin asks, the owner decides (owner decision 2026-12-28). */
  @Post('change-requests')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.CREATED)
  async createChangeRequest(@Body() body: unknown, @Req() req: Request) {
    const dto = CreateAttendanceChangeRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.changeRequests.create(tenantContext, dto);
  }

  @Get('change-requests')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  async listChangeRequests(@Query() query: unknown, @Req() req: Request) {
    const dto = AttendanceChangeRequestQuerySchema.parse(query);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.changeRequests.list(tenantContext, dto);
  }

  @Post('change-requests/:id/approve')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async approveChangeRequest(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const requestId = UuidParamSchema.parse(id);
    const dto = DecideAttendanceChangeRequestSchema.parse(body ?? {});
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.changeRequests.approve(tenantContext, requestId, dto);
  }

  @Post('change-requests/:id/reject')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async rejectChangeRequest(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const requestId = UuidParamSchema.parse(id);
    const dto = DecideAttendanceChangeRequestSchema.parse(body ?? {});
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.changeRequests.reject(tenantContext, requestId, dto);
  }

  /** Academy-wide quick attendance (owner decisions 2026-12-28): every player of every branch, today's groups. */
  @Get('quick/roster')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  async quickRoster(@Req() req: Request) {
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.quickService.roster(tenantContext);
  }

  /** A new player registered while taking quick attendance (coaches too, on this screen only). */
  @Post('quick/players')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.CREATED)
  async quickAddPlayer(@Body() body: unknown, @Req() req: Request) {
    const dto = QuickAddPlayerRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.quickService.addPlayer(tenantContext, dto);
  }

  /** What a player paid while attendance is taken: owner and admins, never required (owner decision 2026-12-29). */
  @Post('quick/payments')
  @RequirePermissions(Permission.ATTENDANCE_MARK, Permission.PAYMENTS_QUICK_RECORD)
  @HttpCode(HttpStatus.CREATED)
  async quickPayment(@Body() body: unknown, @Req() req: Request) {
    const dto = QuickPaymentRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.quickService.recordPayment(tenantContext, dto);
  }

  /** Gives a player his subscription (plan or monthly amount) while attendance is taken; owner and admins. */
  @Post('quick/subscriptions')
  @RequirePermissions(Permission.ATTENDANCE_MARK, Permission.PAYMENTS_QUICK_RECORD)
  @HttpCode(HttpStatus.CREATED)
  async quickSubscription(@Body() body: unknown, @Req() req: Request) {
    const dto = QuickSubscriptionRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.quickService.setSubscription(tenantContext, dto);
  }

  /** Saves the quick attendance as one session of today with a section per group. */
  @Post('quick/finish')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async quickFinish(@Body() body: unknown, @Req() req: Request) {
    const dto = QuickAttendanceFinishRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.quickService.finish(tenantContext, dto);
  }

  /** Today's sessions (timetable + created by hand) with their attendance window (owner decision 2026-11-28). */
  @Get('today')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  async listToday(@Req() req: Request) {
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.todayService.listToday(tenantContext);
  }

  /** Opens the attendance of a timetable session of today while its window is open. */
  @Post('sessions/start')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async startTimetableSession(@Body() body: unknown, @Req() req: Request) {
    const dto = StartTimetableSessionRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.todayService.startTimetableSession(tenantContext, dto);
  }

  @Post('sessions')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.CREATED)
  async createSession(@Body() body: unknown, @Req() req: Request) {
    const dto: CreateAttendanceSession = CreateAttendanceSessionSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.createSession(tenantContext, dto);
  }

  @Get('sessions')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  async listSessions(@Query() query: unknown, @Req() req: Request) {
    const parsedQuery = SessionQuerySchema.parse(query);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.listSessions(tenantContext, parsedQuery);
  }

  /** One session with its players split into sections by group (owner decision 2026-12-29). */
  @Get('sheets/:sheetId')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  async getSheet(@Param('sheetId') sheetId: string, @Req() req: Request) {
    const validId = UuidParamSchema.parse(sheetId);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.getSheet(tenantContext, validId);
  }

  @Get('sessions/:id')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  async getSession(@Param('id') id: string, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.getSession(tenantContext, validId);
  }

  @Post('sessions/:id/close')
  @RequirePermissions(Permission.ATTENDANCE_CLOSE)
  @HttpCode(HttpStatus.OK)
  async closeSession(@Param('id') id: string, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.closeSession(tenantContext, validId);
  }

  @Post('sessions/:id/qr')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async generateQrCode(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const dto: GenerateQrRequest = GenerateQrRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.generateQrCode(tenantContext, validId, dto);
  }

  @Post('sessions/:id/checkin-qr')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async checkInViaQr(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const dto: QrCheckInRequest = QrCheckInRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.checkInViaQr(tenantContext, validId, dto);
  }

  @Post('sessions/:id/scan-player-qr')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async scanPlayerQr(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const dto: ScanPlayerQrRequest = ScanPlayerQrRequestSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.scanPlayerQr(tenantContext, validId, dto);
  }

  @Post('sessions/:id/offline-sync')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async syncOfflineBatch(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const dto: OfflineAttendanceBatchSyncRequest = OfflineAttendanceBatchSyncRequestSchema.parse({
      ...(typeof body === 'object' && body !== null ? body : {}),
      sessionId: validId,
    });
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.syncOfflineBatch(tenantContext, dto);
  }

  @Get('sessions/:id/events')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  async getSessionEvents(@Param('id') id: string, @Req() req: Request) {
    const validId = UuidParamSchema.parse(id);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.getSessionEvents(tenantContext, validId);
  }

  @Post('records')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async recordAttendance(@Body() body: unknown, @Req() req: Request) {
    const dto: AttendanceMutation = AttendanceMutationSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.recordAttendance(tenantContext, dto);
  }

  @Post('records/bulk')
  @RequirePermissions(Permission.ATTENDANCE_MARK)
  @HttpCode(HttpStatus.OK)
  async bulkRecordAttendance(@Body() body: unknown, @Req() req: Request) {
    const dto: BulkAttendanceSubmission = BulkAttendanceSubmissionSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.bulkRecordAttendance(tenantContext, dto);
  }

  @Post('corrections')
  @RequirePermissions(Permission.ATTENDANCE_CORRECT)
  @HttpCode(HttpStatus.OK)
  async correctAttendance(@Body() body: unknown, @Req() req: Request) {
    const dto: AttendanceCorrection = AttendanceCorrectionSchema.parse(body);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.correctAttendance(tenantContext, dto);
  }

  @Get('reports')
  @RequirePermissions(Permission.REPORTS_READ)
  async getAttendanceReports(@Query() query: unknown, @Req() req: Request) {
    const parsedQuery = AttendanceReportQuerySchema.parse(query);
    const tenantContext: TenantContext = (req as Request & { tenantContext: TenantContext })
      .tenantContext;
    return this.attendanceService.getAttendanceReports(tenantContext, parsedQuery);
  }
}
