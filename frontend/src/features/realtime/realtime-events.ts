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

/** Wait before re-opening a stream that was refused or dropped: 2 s growing to 30 s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(30_000, 2_000 * Math.max(1, attempt));
}
