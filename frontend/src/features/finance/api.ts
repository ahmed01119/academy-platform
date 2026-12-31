/**
 * finance API endpoints (backend contract: /v1). Moved verbatim from src/api/client.ts.
 */
import type {
  TenantSubscriptionItem,
  PlayerSubscriptionPlanItem,
  CreatePlayerSubscriptionPlanRequest,
  PlayerSubscriptionItem,
  CreatePlayerSubscriptionRequest,
  FinancialTransactionItem,
  RecordPlayerPaymentRequest,
  ReverseTransactionRequest,
  RecordSessionExpenseRequest,
  ApproveExpenseRequest,
  RejectExpenseRequest,
  SessionCashierSummary,
  CloseSessionCashierRequest,
  AcademyFinancialDashboardMetrics,
  SetPlayerSubscriptionRequest,
  SetPlayerSubscriptionResponse,
  SetUnifiedSubscriptionRequest,
  SubscriptionSettings,
  ExpenseItem,
  ExpenseListResponse,
  ExpenseQuery,
  MyAccountResponse,
  PayStaffRequest,
  PlayerChargesResponse,
  RecordExpenseRequest,
  RepayExpenseRequest,
  SetStaffSalaryRequest,
  StaffAccountsResponse,
  StaffStatement,
  StatementQuery,
  VoidStaffEntryRequest,
} from '@academy/shared';
import { request } from '@/lib/http/request';

const queryOf = (params: object): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return query.size > 0 ? `?${query.toString()}` : '';
};

export const financeApi = {
  async getTenantSubscription(): Promise<TenantSubscriptionItem> {
    return request('/finance/subscription', { method: 'GET', staleWhileRevalidate: true });
  },

  async listPlayerPlans(branchId?: string): Promise<PlayerSubscriptionPlanItem[]> {
    const qs = branchId ? `?branchId=${branchId}` : '';
    return request(`/finance/player-plans${qs}`, { method: 'GET', staleWhileRevalidate: true });
  },

  async createPlayerPlan(
    data: CreatePlayerSubscriptionPlanRequest,
  ): Promise<PlayerSubscriptionPlanItem> {
    return request('/finance/player-plans', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listPlayerSubscriptions(params?: {
    status?: string;
    search?: string;
    playerId?: string;
    /** Only unpaid balances, the longest overdue first. */
    unpaid?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<PlayerSubscriptionItem[]> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    if (params?.playerId) query.set('playerId', params.playerId);
    if (params?.unpaid) query.set('unpaid', 'true');
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString() ? `?${query.toString()}` : '';
    return request(`/finance/player-subscriptions${qs}`, {
      method: 'GET',
      staleWhileRevalidate: true,
    });
  },

  async getPlayerSubscription(playerId: string): Promise<PlayerSubscriptionItem | null> {
    return request(`/finance/player-subscriptions/player/${playerId}`, { method: 'GET' });
  },

  async createPlayerSubscription(
    data: CreatePlayerSubscriptionRequest,
  ): Promise<PlayerSubscriptionItem> {
    return request('/finance/player-subscriptions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** The academy's unified subscription and every player's state (owner and admins). */
  async getSubscriptionSettings(): Promise<SubscriptionSettings> {
    return request('/finance/subscription-settings', { method: 'GET' });
  },

  async setUnifiedSubscription(data: SetUnifiedSubscriptionRequest): Promise<SubscriptionSettings> {
    return request('/finance/subscription-settings/unified', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async setPlayerSubscription(
    playerId: string,
    data: SetPlayerSubscriptionRequest,
  ): Promise<SetPlayerSubscriptionResponse> {
    return request(`/finance/subscription-settings/players/${playerId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async recordPayment(data: RecordPlayerPaymentRequest): Promise<FinancialTransactionItem> {
    return request('/finance/payments/collect', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async reverseTransaction(
    id: string,
    data: ReverseTransactionRequest,
  ): Promise<FinancialTransactionItem> {
    return request(`/finance/transactions/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getSessionCashierSummary(sessionId: string): Promise<SessionCashierSummary> {
    return request(`/finance/sessions/${sessionId}/cashier`, { method: 'GET' });
  },

  async recordSessionExpense(
    sessionId: string,
    data: RecordSessionExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    return request(`/finance/sessions/${sessionId}/expense`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async approveSessionExpense(
    id: string,
    data?: ApproveExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    return request(`/finance/expenses/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  async rejectSessionExpense(
    id: string,
    data: RejectExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    return request(`/finance/expenses/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Expenses and staff accounts (owner decisions 2026-12-31).
  async recordExpense(data: RecordExpenseRequest): Promise<ExpenseItem> {
    return request('/finance/expenses', { method: 'POST', body: JSON.stringify(data) });
  },

  async listExpenses(params: ExpenseQuery = {}): Promise<ExpenseListResponse> {
    return request(`/finance/expenses${queryOf(params)}`, { method: 'GET' });
  },

  async getPlayerCharges(playerId: string): Promise<PlayerChargesResponse> {
    return request(`/finance/players/${playerId}/charges`, { method: 'GET' });
  },

  async repayExpense(id: string, data: RepayExpenseRequest): Promise<PlayerChargesResponse> {
    return request(`/finance/expenses/${id}/repay`, { method: 'POST', body: JSON.stringify(data) });
  },

  async getMyAccount(period: StatementQuery = {}): Promise<MyAccountResponse> {
    return request(`/finance/my-account${queryOf(period)}`, { method: 'GET' });
  },

  async listStaffAccounts(): Promise<StaffAccountsResponse> {
    return request('/finance/staff-accounts', { method: 'GET' });
  },

  async getStaffStatement(userId: string, period: StatementQuery = {}): Promise<StaffStatement> {
    return request(`/finance/staff-accounts/${userId}/statement${queryOf(period)}`, {
      method: 'GET',
    });
  },

  async setStaffSalary(userId: string, data: SetStaffSalaryRequest): Promise<StaffStatement> {
    return request(`/finance/staff-accounts/${userId}/salary`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async payStaff(userId: string, data: PayStaffRequest): Promise<StaffStatement> {
    return request(`/finance/staff-accounts/${userId}/pay`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async voidStaffEntry(id: string, data: VoidStaffEntryRequest): Promise<StaffStatement> {
    return request(`/finance/staff-accounts/entries/${id}/void`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async closeSessionCashier(
    sessionId: string,
    data?: CloseSessionCashierRequest,
  ): Promise<SessionCashierSummary> {
    return request(`/finance/sessions/${sessionId}/close`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  async getDashboardMetrics(branchId?: string): Promise<AcademyFinancialDashboardMetrics> {
    const qs = branchId ? `?branchId=${branchId}` : '';
    return request(`/finance/dashboard${qs}`, { method: 'GET', staleWhileRevalidate: true });
  },
};
