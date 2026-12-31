/**
 * notifications API endpoints (backend contract: /v1). Moved verbatim from src/api/client.ts.
 */
import type {
  AppNotificationItem,
  PushConfigResponse,
  SavePushSubscription,
} from '@academy/shared';
import { request } from '@/lib/http/request';

export const notificationsApi = {
  async list(params?: { unreadOnly?: boolean; limit?: number; offset?: number }): Promise<{
    items: AppNotificationItem[];
    total: number;
    unreadCount: number;
  }> {
    const query = new URLSearchParams();
    if (params?.unreadOnly) query.set('unreadOnly', 'true');
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString() ? `?${query.toString()}` : '';
    return request(`/notifications${qs}`, { method: 'GET', skipCache: true });
  },

  async getUnreadCount(): Promise<{ unreadCount: number }> {
    // Never from the short GET cache: live updates ask for the new count right away.
    return request('/notifications/unread-count', { method: 'GET', skipCache: true });
  },

  async markRead(id: string): Promise<AppNotificationItem> {
    return request(`/notifications/${id}/read`, { method: 'PATCH' });
  },

  async markAllRead(): Promise<{ success: boolean; markedCount: number }> {
    return request('/notifications/mark-all-read', { method: 'POST' });
  },

  async pushKey(): Promise<PushConfigResponse> {
    return request('/notifications/push/key', { method: 'GET' });
  },

  async savePushSubscription(subscription: SavePushSubscription): Promise<void> {
    await request('/notifications/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscription),
    });
  },

  /** `keepalive` lets the request finish while the page goes away (signing out). */
  async removePushSubscription(endpoint: string): Promise<void> {
    await request('/notifications/push/subscriptions/remove', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
      keepalive: true,
    });
  },
};
