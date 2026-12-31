/**
 * Academy reports (owner decision 2026-11-28): groups, sessions and attendance per branch for a day, a week or a month,
 * compared with the period before.
 */
import type { AcademyReport, AtRiskPlayersResponse, ReportPeriod } from '@academy/shared';
import { request } from '@/lib/http/request';

export const reportsApi = {
  async getAcademyReport(params: {
    period: ReportPeriod;
    date?: string;
    branchId?: string;
  }): Promise<AcademyReport> {
    const query = new URLSearchParams({ period: params.period });
    if (params.date) query.set('date', params.date);
    if (params.branchId) query.set('branchId', params.branchId);
    return request(`/reports/academy?${query.toString()}`, { method: 'GET', skipCache: true });
  },

  /** Players likely to leave: several absences in a row, or a subscription unpaid for long (2026-12-31). */
  async getAtRiskPlayers(branchId?: string): Promise<AtRiskPlayersResponse> {
    const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return request(`/reports/at-risk-players${query}`, { method: 'GET' });
  },
};
