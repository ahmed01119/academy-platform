import { describe, expect, it } from 'vitest';
import * as client from './client';

/**
 * Guards the public shape of the aggregated API client.
 * The list below is the exact inventory that existed before the client was split into
 * `@/lib/http` + `@/features/<domain>/api`. Removing or renaming a method breaks callers.
 */
const EXPECTED_API_SURFACE: Record<string, string[]> = {
  auth: 'register login logout refresh forgotPassword resetPassword verifyEmail resendVerification sendEmailCode verifyEmailCode getMe changePassword updateProfile'.split(
    ' ',
  ),
  tenancy:
    'getMyMemberships switchTenant listStaff updateCoachDelegation updateCoachAttendanceCorrection updateMembershipBranch listBranches getProfile updateProfile updateLogo createStaffAccount inviteStaff listInvitations resendInvitation revokeInvitation revokeMembership acceptInvitation'.split(
      ' ',
    ),
  branches: 'list get create update getDeletionImpact archive'.split(' '),
  players:
    'list listAll get create createAccount importMany update getQrCard rotateQrCard revokeQrCard listJoinRequests listJoinRequestMatches reviewJoinRequest getDeletionImpact safeDelete'.split(
      ' ',
    ),
  enrollments: 'list create transfer'.split(' '),
  groups:
    'list get create update assignCoach removeCoach assignPlayer removePlayer createSchedule deleteSchedule getCalendar updateSchedule createScheduleException deleteScheduleException'.split(
      ' ',
    ),
  attendance:
    'listSessions getSession today startTimetableSession quickRoster quickAddPlayer quickPayment quickSubscription getSheet quickFinish quickScan createChangeRequest listChangeRequests approveChangeRequest rejectChangeRequest createSession closeSession generateQr checkInViaQr scanPlayerQr syncOfflineBatch recordAttendance bulkRecordAttendance correctAttendance getSessionEvents getReports'.split(
      ' ',
    ),
  platform:
    'getDashboard getMetrics listAcademies createAcademy getAcademyDeletionImpact archiveAcademy updateAcademyStatus requestSupportAccess listAuditLogs getSecurityEvents listUsers revokeUserSessions eraseUser updateUserSecurityPolicy listSaaSPlans createSaaSPlan updateSaaSPlan updateTenantSubscription listAnnouncements createAnnouncement updateAnnouncement listAcademyApplications reviewAcademyApplication getStorageMetrics dryRunStorageMaintenance executeStorageMaintenance inviteSuperAdmin inviteUser updatePlatformAdminRole'.split(
      ' ',
    ),
  finance:
    'getTenantSubscription listPlayerPlans createPlayerPlan listPlayerSubscriptions getPlayerSubscription createPlayerSubscription recordPayment reverseTransaction getSessionCashierSummary recordSessionExpense approveSessionExpense rejectSessionExpense closeSessionCashier getDashboardMetrics getSubscriptionSettings setUnifiedSubscription setPlayerSubscription recordExpense listExpenses getPlayerCharges repayExpense getMyAccount listStaffAccounts getStaffStatement setStaffSalary payStaff voidStaffEntry'.split(
      ' ',
    ),
  evaluations:
    'listTemplates createTemplate createEvaluation listPlayerEvaluations getPlayerDevelopmentProfile listSessionEvaluations getRankings'.split(
      ' ',
    ),
  portal:
    'getPlayerProfile getMyPlayerQrCard getGuardianProfile redeemClaimToken generateClaimToken requestGuardianLink getGuardianLinkRequest decideGuardianLink listPublicAcademies submitPlayerJoinRequest listMyJoinRequests'.split(
      ' ',
    ),
  notifications:
    'list getUnreadCount markRead markAllRead pushKey savePushSubscription removePushSubscription'.split(
      ' ',
    ),
  reports: ['getAcademyReport', 'getAtRiskPlayers'],
  payments:
    'listFamilyAccounts startOnlinePayment getOnlinePayment getPlatformSubscriptionQuote payPlatformSubscription getAcademyOnlineSummary listPayoutBalances listPayouts recordPayout'.split(
      ' ',
    ),
};

describe('api client public contract', () => {
  it('exposes exactly the expected domains', () => {
    expect(Object.keys(client.api).sort()).toEqual(Object.keys(EXPECTED_API_SURFACE).sort());
  });

  it.each(Object.entries(EXPECTED_API_SURFACE))('%s exposes every method', (domain, methods) => {
    const section = client.api[domain as keyof typeof client.api] as Record<string, unknown>;
    expect(Object.keys(section).sort()).toEqual([...methods].sort());
    methods.forEach((m) => expect(typeof section[m]).toBe('function'));
  });

  it('keeps the legacy named and default exports', () => {
    expect(client.apiClient).toBe(client.api);
    expect(client.default).toBe(client.api);
    for (const name of [
      'ApiError',
      'setActiveTenantIdHeader',
      'getActiveTenantIdHeader',
      'onAuthEvent',
      'executeSingleFlightTokenRefresh',
      'clearApiCache',
    ] as const) {
      expect(client[name]).toBeDefined();
    }
  });
});
