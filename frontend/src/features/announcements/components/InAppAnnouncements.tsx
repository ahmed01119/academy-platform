'use client';

import React, { useEffect, useState } from 'react';
import type { AnnouncementView } from '@academy/shared';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { announcementsApi } from '../api';
import { AnnouncementBanner } from './AnnouncementBanner';

const STORAGE_KEY = 'academy_dismissed_announcements';
/** Enough to remember what is running, without growing for ever. */
const REMEMBERED = 30;

/** An announcement whose words change is news again. */
const keyOf = (a: AnnouncementView) =>
  `${a.id}:${a.title}:${a.message}`;

function readDismissed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

/** The platform's announcements above every page of the app, until dismissed on this device. */
export function InAppAnnouncements() {
  const { user } = useAuth();
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const [items, setItems] = useState<AnnouncementView[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let isCurrent = true;
    setDismissed(readDismissed());
    announcementsApi
      .listMine()
      .then((next) => {
        if (isCurrent) setItems(next);
      })
      // Never in the way of the page itself.
      .catch(() => undefined);
    return () => {
      isCurrent = false;
      setItems([]);
    };
  }, [userId]);

  const dismiss = (item: AnnouncementView) => {
    const next = [...dismissed, keyOf(item)].slice(-REMEMBERED);
    setDismissed(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private browsing: hidden until the page is reloaded.
    }
  };

  const shown = items.filter((a) => !dismissed.includes(keyOf(a)));
  if (shown.length === 0) return null;
  return (
    <section
      aria-label={isAr ? 'إعلانات المنصة' : 'Platform announcements'}
      className="space-y-3 print:hidden"
    >
      {shown.map((item) => (
        <AnnouncementBanner key={item.id} item={item} isAr={isAr} onDismiss={() => dismiss(item)} />
      ))}
    </section>
  );
}
