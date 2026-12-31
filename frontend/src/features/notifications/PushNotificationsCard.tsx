'use client';

import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useToast } from '@/components/ui';
import { disablePush, enablePush, readPushState, type PushState } from './push';

/**
 * Lets a guardian get the news of his children on this phone (owner decision 2026-12-31). Shows nothing where phone
 * notifications cannot work; the same news is always under the bell.
 */
export function PushNotificationsCard({ ar }: { ar: boolean }) {
  const { toast } = useToast();
  const [state, setState] = useState<PushState>('unavailable');
  const [isSaving, setIsSaving] = useState(false);
  const locale = ar ? 'ar' : 'en';

  useEffect(() => {
    let cancelled = false;
    readPushState(locale).then(
      (s) => {
        if (!cancelled) setState(s);
      },
      // Not known now (offline, no session yet): the card stays hidden until the next visit.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [locale]);

  if (state === 'unavailable') return null;

  const toggle = async () => {
    setIsSaving(true);
    try {
      setState(state === 'on' ? await disablePush() : await enablePush(locale));
    } catch {
      toast.error(
        ar ? 'مقدرناش نغيّر الإشعارات، جرّب تاني' : 'Could not change notifications, try again',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const text: Record<Exclude<PushState, 'unavailable'>, string> = ar
    ? {
        on: 'الإشعارات شغالة على الجهاز ده.',
        off: 'اعرف على طول لما ابنك يحضر أو يغيب، ولما الاشتراك يقرب يتجدد.',
        blocked: 'الإشعارات مقفولة للموقع ده. افتحها من إعدادات المتصفح وبعدين ارجع هنا.',
        'needs-install':
          'على الآيفون: دوس على زرار المشاركة، واختار "إضافة إلى الشاشة الرئيسية"، وافتح المنصة من هناك عشان تشغّل الإشعارات.',
      }
    : {
        on: 'Notifications are on for this device.',
        off: 'Know right away when your child attends or is absent, and when a subscription is about to renew.',
        blocked:
          'Notifications are blocked for this site. Allow them in the browser settings, then come back.',
        'needs-install':
          'On iPhone: tap Share, choose "Add to Home Screen", and open the platform from there to turn notifications on.',
      };

  return (
    <section
      data-testid="push-card"
      data-state={state}
      className="flex flex-wrap items-center gap-3 rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-4 shadow-sm"
    >
      <BellRing className="h-5 w-5 shrink-0 text-(--guardian-accent-text)" aria-hidden />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-bold text-(--text-main)">
          {ar ? 'إشعارات على الموبايل' : 'Phone notifications'}
        </h2>
        <p className="mt-0.5 text-xs leading-relaxed text-(--text-muted)">{text[state]}</p>
      </div>
      {(state === 'on' || state === 'off') && (
        <button
          type="button"
          id="btn-push-toggle"
          onClick={() => void toggle()}
          disabled={isSaving}
          className={`rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50 ${
            state === 'on'
              ? 'border border-(--border-subtle) text-(--text-muted) hover:text-(--text-main)'
              : 'bg-(--guardian-accent) text-(--guardian-accent-fg)'
          }`}
        >
          {isSaving
            ? ar
              ? 'لحظة...'
              : 'One moment...'
            : state === 'on'
              ? ar
                ? 'قفلها'
                : 'Turn off'
              : ar
                ? 'شغّل الإشعارات'
                : 'Turn on'}
        </button>
      )}
    </section>
  );
}
