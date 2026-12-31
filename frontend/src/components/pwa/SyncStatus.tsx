'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { offlineEngine } from '@/utils/offline-engine';
import { offlineStore } from '@/utils/offline-attendance-store';
import {
  isToSend,
  readWaiting,
  sendWaiting,
  WAITING_CHANGED,
} from '@/features/attendance/offline-quick';

export function SyncStatus() {
  const { activeTenant, user } = useAuth();
  const tenantId = activeTenant?.tenantId;
  const userId = user?.id;
  const { locale } = useLocale();
  const pathname = usePathname();
  // Start "online" and read the real state in the browser only. Node 21+ has a global `navigator` without `onLine`, so
  // reading it during the server render meant "offline": the chip was rendered on every page and never went away.
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  /** Quick attendance finished offline and not sent yet. */
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const count = await offlineEngine.pendingCount(activeTenant?.tenantId);
      if (!cancelled) setPending(count);
    };
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeTenant?.tenantId]);

  useEffect(() => {
    if (!online) return;
    void (async () => {
      const scans = await offlineStore.getPendingScans();
      const sessionIds = [...new Set(scans.map((item) => item.sessionId))];
      for (const sessionId of sessionIds) {
        try {
          await offlineStore.syncPendingScans(sessionId);
        } catch {
          // Keep queued items; next interval retries.
        }
      }
    })();
  }, [online]);

  // Quick attendance finished offline is sent from any page, and retried while it waits (2026-12-31).
  useEffect(() => {
    if (!tenantId || !userId) return;
    const owner = { tenantId, userId };
    const count = () => setWaiting(readWaiting(owner).filter(isToSend).length);
    const attempt = () => {
      if (navigator.onLine && readWaiting(owner).some(isToSend)) void sendWaiting(owner);
    };
    count();
    if (online) attempt();
    const timer = window.setInterval(attempt, 30000);
    window.addEventListener(WAITING_CHANGED, count);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(WAITING_CHANGED, count);
    };
  }, [online, tenantId, userId]);

  const queued = pending + waiting;
  if (online && queued === 0) return null;
  // Quick attendance says it itself, and its finish button is where this would be.
  if (pathname === '/attendance/branch') return null;

  const label = online
    ? locale === 'ar'
      ? `${queued} عملية بانتظار المزامنة`
      : `${queued} queued for sync`
    : locale === 'ar'
      ? 'غير متصل — الحضور والمسودات محفوظة محلياً'
      : 'Offline — attendance and drafts stay on this device';

  return (
    <div className="fixed bottom-4 start-4 z-40 rounded-full border border-(--border-app) bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-(--text-muted) shadow-sm">
      {label}
    </div>
  );
}
