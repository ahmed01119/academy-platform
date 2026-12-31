/**
 * attendance API endpoints (backend contract: /v1). Moved verbatim from src/api/client.ts.
 */
import type {
  AttendanceCorrection,
  AttendanceEventSummary,
  AttendanceMutation,
  AttendanceReportQuery,
  AttendanceReportSummary,
  AttendanceRosterItem,
  AttendanceSheet,
  BulkAttendanceSubmission,
  BulkRecordAttendanceResult,
  CreateAttendanceSession,
  GenerateQrRequest,
  GenerateQrResponse,
  QrCheckInRequest,
  RecordAttendanceResult,
  SessionDetails,
  SessionQuery,
  SessionSummary,
  ScanPlayerQrRequest,
  ScanPlayerQrResponse,
  OfflineAttendanceBatchSyncRequest,
  OfflineAttendanceBatchSyncResponse,
  QuickAddPlayerRequest,
  QuickAttendanceFinishRequest,
  QuickAttendanceFinishResponse,
  QuickPaymentRequest,
  QuickPaymentResponse,
  QuickRosterPlayer,
  QuickRosterResponse,
  QuickScanResponse,
  QuickSubscriptionRequest,
  QuickSubscriptionResponse,
  AttendanceChangeRequestItem,
  AttendanceChangeRequestStatus,
  CreateAttendanceChangeRequest,
  StartTimetableSessionRequest,
  TodaySession,
} from '@academy/shared';
import { request } from '@/lib/http/request';

export const attendanceApi = {
  /** `fresh` waits for the server (taking attendance needs the sessions as they are now). */
  async listSessions(
    params?: Partial<SessionQuery>,
    opts: { fresh?: boolean } = {},
  ): Promise<{
    items: SessionSummary[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const query = new URLSearchParams();
    if (params?.branchId) query.set('branchId', params.branchId);
    if (params?.groupId) query.set('groupId', params.groupId);
    if (params?.coachUserId) query.set('coachUserId', params.coachUserId);
    if (params?.status) query.set('status', params.status);
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : '';
    return request(`/attendance/sessions${qs}`, {
      method: 'GET',
      staleWhileRevalidate: !opts.fresh,
    });
  },

  /** `fresh` bypasses the short GET cache (live counters such as the QR scanner's). */
  async getSession(id: string, opts: { fresh?: boolean } = {}): Promise<SessionDetails> {
    return request(`/attendance/sessions/${id}`, {
      method: 'GET',
      skipCache: opts.fresh,
    });
  },

  /** Today's sessions (timetable + created by hand) with their attendance window. */
  async today(): Promise<{ date: string; items: TodaySession[] }> {
    return request('/attendance/today', { method: 'GET', skipCache: true });
  },

  /** Opens (or reuses) the attendance session of a timetable session of today while its window is open. */
  async startTimetableSession(
    data: StartTimetableSessionRequest,
  ): Promise<{ sessionId: string; created: boolean }> {
    return request('/attendance/sessions/start', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Academy-wide quick attendance (owner decisions 2026-12-28): every player of every branch, today's groups. */
  async quickRoster(): Promise<QuickRosterResponse> {
    return request('/attendance/quick/roster', { method: 'GET', skipCache: true });
  },

  /** Registers a new player from the quick attendance screen and adds him to the chosen group. */
  async quickAddPlayer(data: QuickAddPlayerRequest): Promise<QuickRosterPlayer> {
    return request('/attendance/quick/players', { method: 'POST', body: JSON.stringify(data) });
  },

  /** What a player paid while attendance is taken (owner and admins, never required). */
  /** `tenantId`: the academy it was typed in, when it is sent later from the device. */
  async quickPayment(data: QuickPaymentRequest, tenantId?: string): Promise<QuickPaymentResponse> {
    return request('/attendance/quick/payments', {
      method: 'POST',
      body: JSON.stringify(data),
      tenantId,
    });
  },

  /** One session with its players split into sections by group. */
  async getSheet(sheetId: string): Promise<AttendanceSheet> {
    return request(`/attendance/sheets/${sheetId}`, { method: 'GET', skipCache: true });
  },

  /** Gives a player his subscription (a plan or a monthly amount) from the quick attendance screen. */
  async quickSubscription(data: QuickSubscriptionRequest): Promise<QuickSubscriptionResponse> {
    return request('/attendance/quick/subscriptions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Saves the quick attendance as one session of today with a section per group. */
  async quickFinish(
    data: QuickAttendanceFinishRequest,
    tenantId?: string,
  ): Promise<QuickAttendanceFinishResponse> {
    return request('/attendance/quick/finish', {
      method: 'POST',
      body: JSON.stringify(data),
      tenantId,
    });
  },

  /** A player card scanned on the quick attendance screen: who it is, present or late (nothing is saved). */
  async quickScan(qrCardCode: string): Promise<QuickScanResponse> {
    return request('/attendance/quick/scan', {
      method: 'POST',
      body: JSON.stringify({ qrCardCode }),
    });
  },

  /** Asks to change a closed session (the owner's own request applies at once). */
  async createChangeRequest(
    data: CreateAttendanceChangeRequest,
  ): Promise<AttendanceChangeRequestItem> {
    return request('/attendance/change-requests', { method: 'POST', body: JSON.stringify(data) });
  },

  async listChangeRequests(
    status?: AttendanceChangeRequestStatus,
  ): Promise<AttendanceChangeRequestItem[]> {
    const qs = status ? `?status=${status}` : '';
    return request(`/attendance/change-requests${qs}`, { method: 'GET', skipCache: true });
  },

  async approveChangeRequest(id: string, note?: string): Promise<AttendanceChangeRequestItem> {
    return request(`/attendance/change-requests/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(note ? { note } : {}),
    });
  },

  async rejectChangeRequest(id: string, note?: string): Promise<AttendanceChangeRequestItem> {
    return request(`/attendance/change-requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify(note ? { note } : {}),
    });
  },

  async createSession(data: CreateAttendanceSession): Promise<SessionSummary> {
    return request('/attendance/sessions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async closeSession(id: string): Promise<SessionSummary> {
    return request(`/attendance/sessions/${id}/close`, {
      method: 'POST',
    });
  },

  async generateQr(id: string, data?: GenerateQrRequest): Promise<GenerateQrResponse> {
    return request(`/attendance/sessions/${id}/qr`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  async checkInViaQr(sessionId: string, data: QrCheckInRequest): Promise<AttendanceRosterItem> {
    return request(`/attendance/sessions/${sessionId}/checkin-qr`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async scanPlayerQr(sessionId: string, data: ScanPlayerQrRequest): Promise<ScanPlayerQrResponse> {
    return request(`/attendance/sessions/${sessionId}/scan-player-qr`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async syncOfflineBatch(
    sessionId: string,
    data: OfflineAttendanceBatchSyncRequest,
  ): Promise<OfflineAttendanceBatchSyncResponse> {
    return request(`/attendance/sessions/${sessionId}/offline-sync`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async recordAttendance(data: AttendanceMutation): Promise<RecordAttendanceResult> {
    return request('/attendance/records', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async bulkRecordAttendance(data: BulkAttendanceSubmission): Promise<BulkRecordAttendanceResult> {
    return request('/attendance/records/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async correctAttendance(data: AttendanceCorrection): Promise<AttendanceRosterItem> {
    return request('/attendance/corrections', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getSessionEvents(sessionId: string): Promise<AttendanceEventSummary[]> {
    return request(`/attendance/sessions/${sessionId}/events`, {
      method: 'GET',
    });
  },

  async getReports(params?: AttendanceReportQuery): Promise<AttendanceReportSummary> {
    const query = new URLSearchParams();
    if (params?.branchId) query.set('branchId', params.branchId);
    if (params?.groupId) query.set('groupId', params.groupId);
    if (params?.playerId) query.set('playerId', params.playerId);
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return request(`/attendance/reports${qs}`, {
      method: 'GET',
    });
  },
};
