'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, Plus } from 'lucide-react';
import type { PlatformAnnouncementItem } from '@academy/shared';
import { apiClient } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { TableSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/Toast';
import { useLocale } from '@/contexts/locale-context';
import { AnnouncementBanner } from '@/features/announcements/components/AnnouncementBanner';
import { getErrorMessage } from '@/lib/http/api-error';
import { AnnouncementFormModal } from './AnnouncementFormModal';

function statusOf(a: PlatformAnnouncementItem, isAr: boolean) {
  const now = Date.now();
  if (!a.isActive)
    return { label: isAr ? 'متوقف' : 'Stopped', style: 'bg-slate-500/15 text-(--text-muted)' };
  if (a.endsAt && new Date(a.endsAt).getTime() <= now)
    return { label: isAr ? 'خلص' : 'Ended', style: 'bg-slate-500/15 text-(--text-muted)' };
  if (new Date(a.startsAt).getTime() > now)
    return { label: isAr ? 'لسه هيبدأ' : 'Scheduled', style: 'bg-sky-500/15 text-sky-600' };
  return { label: isAr ? 'ظاهر دلوقتي' : 'Showing', style: 'bg-emerald-500/15 text-emerald-600' };
}

/** Announcements and offers written by the platform admins (owner decision 2026-12-31). */
export function PlatformAnnouncementsTab() {
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { toast } = useToast();
  const [items, setItems] = useState<PlatformAnnouncementItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Undefined: closed. Null: a new one. */
  const [editing, setEditing] = useState<PlatformAnnouncementItem | null | undefined>(undefined);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await apiClient.platform.listAnnouncements());
      setError(null);
    } catch (err) {
      setError(
        getErrorMessage(err, isAr ? 'تعذر تحميل الإعلانات' : 'Could not load the announcements'),
      );
    }
  }, [isAr]);
  useEffect(() => void load(), [load]);

  const toggle = async (item: PlatformAnnouncementItem) => {
    setBusyId(item.id);
    try {
      await apiClient.platform.updateAnnouncement(item.id, { isActive: !item.isActive });
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر حفظ التغيير' : 'Could not save the change'));
    } finally {
      setBusyId(null);
    }
  };

  const day = (iso: string | Date) =>
    new Date(iso).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-(--text-muted)">
          {isAr
            ? 'اكتب خبر أو عرض، واختار يظهر فين ولحد إمتى.'
            : 'Write news or an offer, and choose where and until when it shows.'}
        </p>
        <Button
          id="btn-new-announcement"
          variant="primary"
          size="sm"
          icon={<Plus className="h-4 w-4" />}
          onClick={() => setEditing(null)}
        >
          {isAr ? 'إعلان جديد' : 'New announcement'}
        </Button>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {!items && !error && <TableSkeleton rows={3} cols={3} />}
      {items?.length === 0 && (
        <EmptyState
          icon={Megaphone}
          title={isAr ? 'لسه مفيش إعلانات' : 'No announcements yet'}
          description={
            isAr
              ? 'أول إعلان تكتبه هيظهر هنا وتقدر توقفه أو تعدله.'
              : 'The first one you write appears here, to stop or edit.'
          }
        />
      )}
      <ul className="space-y-4">
        {items?.map((item) => {
          const status = statusOf(item, isAr);
          return (
            <li
              key={item.id}
              data-announcement-id={item.id}
              className="space-y-3 rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-(--text-muted)">
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${status.style}`}>
                  {status.label}
                </span>
                <span>
                  {isAr ? 'من ' : 'From '}
                  {day(item.startsAt)}
                  {item.endsAt && `${isAr ? ' لحد ' : ' to '}${day(item.endsAt)}`}
                </span>
                {item.showOnLanding && <span>· {isAr ? 'الصفحة الرئيسية' : 'Landing page'}</span>}
                {item.showInApp && <span>· {isAr ? 'جوه المنصة' : 'Inside the app'}</span>}
              </div>
              <AnnouncementBanner
                item={{ ...item, endsAt: item.endsAt ? new Date(item.endsAt).toISOString() : null }}
                isAr={isAr}
              />
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(item)}>
                  {isAr ? 'تعديل' : 'Edit'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busyId !== null}
                  onClick={() => void toggle(item)}
                >
                  {item.isActive ? (isAr ? 'وقّفه' : 'Stop') : isAr ? 'شغّله تاني' : 'Show again'}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {editing !== undefined && (
        <AnnouncementFormModal
          announcement={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => void load()}
        />
      )}
    </div>
  );
}
