/**
 * Live updates (owner decision 2026-11-29): the API pushes "something changed" over one server-sent events stream
 * per signed-in tab, and the pages that show it reload through the usual API. These are the window events the
 * stream is turned into.
 */

/** The bell (and its open list) reload. Also fired by the app after marking notifications read. */
export const NOTIFICATIONS_CHANGED_EVENT = 'refresh-notifications';
/** Academy applications were submitted, reviewed or answered (platform staff pages). */
export const APPLICATIONS_CHANGED_EVENT = 'realtime:applications';

export const REALTIME_STREAM_URL = '/v1/realtime/stream';

/** Server event name → window event. Unknown names (the `ping` heartbeat) map to nothing. */
export const WINDOW_EVENT_FOR: Record<string, string> = {
  notification: NOTIFICATIONS_CHANGED_EVENT,
  applications: APPLICATIONS_CHANGED_EVENT,
};

let liveStreamOpen = false;
/** Kept by RealtimeUpdates: while the stream is open the server tells this tab about changes. */
export function setLiveStreamOpen(open: boolean): void {
  liveStreamOpen = open;
}
export function isLiveStreamOpen(): boolean {
  return liveStreamOpen;
}

/** How often a page asks for the unread count by itself. */
export const UNREAD_POLL_MS = 30_000;
/** With the live stream open the question is only a safety net. */
export const UNREAD_POLL_LIVE_MS = 5 * 60_000;

/** Whether a page should ask now. A hidden tab never does: it catches up when it is looked at again. */
export function shouldPollUnread(state: {
  hidden: boolean;
  live: boolean;
  sinceLastMs: number;
}): boolean {
  if (state.hidden) return false;
  // Timers fire a little early or late; the margin keeps the ordinary rhythm.
  return state.sinceLastMs >= (state.live ? UNREAD_POLL_LIVE_MS : UNREAD_POLL_MS) - 1_000;
}

/** Wait before re-opening a stream that was refused or dropped: 2 s growing to 30 s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(30_000, 2_000 * Math.max(1, attempt));
}
