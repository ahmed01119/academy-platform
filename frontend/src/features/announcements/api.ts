import type { AnnouncementView, PublicPlatformInfo } from '@academy/shared';
import { request } from '@/lib/http/request';

export const announcementsApi = {
  /** Plans, announcements and the running offer, for visitors who are not signed in. */
  async getPlatformInfo(): Promise<PublicPlatformInfo> {
    return request('/platform-info', { method: 'GET' });
  },

  /** What the signed-in user sees inside the app. */
  async listMine(): Promise<AnnouncementView[]> {
    return request('/announcements', { method: 'GET' });
  },
};
