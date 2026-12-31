/**
 * players API endpoints (backend contract: /v1). Moved verbatim from src/api/client.ts.
 */
import type {
  CreatedAccountResult,
  CreatePlayerAccountRequest,
  CreatePlayerRequest,
  ImportPlayersRequest,
  ImportPlayersResponse,
  PlayerDetails,
  PlayerDeletionImpact,
  PlayerDeletionResponse,
  PlayerStatus,
  PlayerSummary,
  UpdatePlayerRequest,
  PlayerQrCardResponse,
  RotatePlayerQrCardRequest,
  RevokePlayerQrCardRequest,
  JoinRequestMatch,
  PlayerJoinRequestItem,
  ReviewPlayerJoinRequest,
} from '@academy/shared';
import { request } from '@/lib/http/request';

export const playersApi = {
  async list(params?: {
    search?: string;
    branchId?: string;
    status?: PlayerStatus;
    page?: number;
    limit?: number;
  }): Promise<{
    items: PlayerSummary[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.branchId) query.set('branchId', params.branchId);
    if (params?.status) query.set('status', params.status);
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : '';
    return request(`/players${qs}`, {
      method: 'GET',
      staleWhileRevalidate: true,
    });
  },

  /** Every player these filters show, with their groups: read now, page after page (the Excel download). */
  async listAll(filters: {
    search?: string;
    branchId?: string;
    status?: PlayerStatus;
  }): Promise<PlayerSummary[]> {
    const all = new Map<string, PlayerSummary>();
    for (let page = 1, pages = 1; page <= pages; page++) {
      const query = new URLSearchParams({ page: String(page), limit: '100', withGroups: 'true' });
      for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
      const res = await request<{ items: PlayerSummary[]; totalPages: number }>(
        `/players?${query.toString()}`,
        { method: 'GET', skipCache: true },
      );
      for (const player of res.items) all.set(player.id, player);
      pages = res.totalPages;
    }
    return [...all.values()];
  },

  /** A sign-in account for a player registered without one, or for the guardian named in `guardianId`. */
  async createAccount(id: string, data: CreatePlayerAccountRequest): Promise<CreatedAccountResult> {
    return request(`/players/${id}/account`, { method: 'POST', body: JSON.stringify(data) });
  },

  async get(id: string): Promise<PlayerDetails> {
    return request(`/players/${id}`, {
      method: 'GET',
    });
  },

  /** `academyId`: another academy than the open one (platform staff, owner decision 2026-11-29). */
  async create(data: CreatePlayerRequest, academyId?: string): Promise<PlayerSummary> {
    return request('/players', {
      method: 'POST',
      body: JSON.stringify(data),
      tenantId: academyId,
    });
  },

  /** Many players from a sheet; with `dryRun` nothing is saved. */
  async importMany(data: ImportPlayersRequest): Promise<ImportPlayersResponse> {
    return request('/players/import', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async update(id: string, data: UpdatePlayerRequest): Promise<PlayerSummary> {
    return request(`/players/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async getQrCard(id: string): Promise<PlayerQrCardResponse> {
    return request(`/players/${id}/qr-card`, {
      method: 'GET',
    });
  },

  async rotateQrCard(id: string, data?: RotatePlayerQrCardRequest): Promise<PlayerQrCardResponse> {
    return request(`/players/${id}/qr-card/rotate`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  async revokeQrCard(id: string, data: RevokePlayerQrCardRequest): Promise<PlayerQrCardResponse> {
    return request(`/players/${id}/qr-card/revoke`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listJoinRequests(status?: string): Promise<PlayerJoinRequestItem[]> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return request(`/players/registration-requests${qs}`, {
      method: 'GET',
      staleWhileRevalidate: true,
    });
  },

  /** Registered players who may be the one in this join request. */
  async listJoinRequestMatches(id: string): Promise<JoinRequestMatch[]> {
    return request(`/players/registration-requests/${id}/matches`, {
      method: 'GET',
      skipCache: true,
    });
  },

  async reviewJoinRequest(
    id: string,
    data: ReviewPlayerJoinRequest,
  ): Promise<PlayerJoinRequestItem> {
    return request(`/players/registration-requests/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getDeletionImpact(id: string): Promise<PlayerDeletionImpact> {
    return request(`/players/${id}/deletion-impact`, {
      method: 'GET',
    });
  },

  async safeDelete(id: string): Promise<PlayerDeletionResponse> {
    return request(`/players/${id}`, {
      method: 'DELETE',
    });
  },
};
