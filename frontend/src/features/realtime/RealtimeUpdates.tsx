'use client';

import { useEffect } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { api } from '@/api/client';
import {
  APPLICATIONS_CHANGED_EVENT,
  NOTIFICATIONS_CHANGED_EVENT,
  REALTIME_STREAM_URL,
  WINDOW_EVENT_FOR,
  reconnectDelay,
  setLiveStreamOpen,
} from './realtime-events';

const fire = (name: string) => window.dispatchEvent(new Event(name));

/**
 * Keeps one live stream open while a user is signed in and turns its events into window events
 * (owner decision 2026-11-29: a new notification or academy application shows for everyone at the same time).
 *
 * The browser re-opens a dropped stream by itself. A refused one (the sign-in expired) is closed for good, so it is
 * re-opened here after any API call has renewed the sign-in; anything missed meanwhile is reloaded.
 */
export function RealtimeUpdates() {
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId || typeof EventSource === 'undefined') return;
    let source: EventSource | null = null;
    let timer: number | undefined;
    let attempt = 0;
    let missedSome = false;
    let stopped = false;

    const catchUp = () => {
      fire(NOTIFICATIONS_CHANGED_EVENT);
      fire(APPLICATIONS_CHANGED_EVENT);
    };

    const open = () => {
      source = new EventSource(REALTIME_STREAM_URL, { withCredentials: true });
      for (const [serverEvent, windowEvent] of Object.entries(WINDOW_EVENT_FOR)) {
        source.addEventListener(serverEvent, () => fire(windowEvent));
      }
      source.onopen = () => {
        attempt = 0;
        setLiveStreamOpen(true);
        if (missedSome) catchUp();
        missedSome = false;
      };
      source.onerror = () => {
        missedSome = true;
        setLiveStreamOpen(false);
        if (source?.readyState !== EventSource.CLOSED || stopped) return;
        source.close();
        attempt += 1;
        timer = window.setTimeout(() => {
          // Renews an expired sign-in (refresh-and-retry), then listens again.
          void api.notifications
            .getUnreadCount()
            .catch(() => undefined)
            .finally(() => {
              if (!stopped) open();
            });
        }, reconnectDelay(attempt));
      };
    };

    open();
    // Back on a tab that slept: reload what may have changed meanwhile.
    const onVisible = () => {
      if (document.visibilityState === 'visible') catchUp();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      stopped = true;
      setLiveStreamOpen(false);
      window.clearTimeout(timer);
      source?.close();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId]);

  return null;
}
