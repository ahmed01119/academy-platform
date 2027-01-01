'use client';

import React from 'react';
import { BellRing, X } from 'lucide-react';
import { useToast } from '@/components/ui';
import type { PushState } from './push';
import { usePushDevice } from './usePushDevice';

interface PushNotificationsCardProps {
  ar: boolean;
  /**
   * guardian: his home page, about his children. bell: the switch in the list of notifications.
   * prompt: the offer above the pages, only while there is something to turn on.
   */
  variant?: 'guardian' | 'bell' | 'prompt';
  isHidden?: boolean;
  onClose?: () => void;
}

/**
 * Lets a person get his notifications on this phone (owner decisions 2026-12-31). Shows nothing where phone
 * notifications cannot work; the same news is always under the bell.
 */
export function PushNotificationsCard({
  ar,
  variant = 'guardian',
  isHidden = false,
  onClose,
}: PushNotificationsCardProps) {
  const { toast } = useToast();
  const { state, isSaving, toggle: change } = usePushDevice(ar ? 'ar' : 'en');

  if (state === 'unavailable' || isHidden) return null;
  if (variant === 'prompt' && (state === 'on' || state === 'blocked')) return null;

  const toggle = () =>
    change().catch(() =>
      toast.error(
        ar ? 'مقدرناش نغيّر الإشعارات، جرّب تاني' : 'Could not change notifications, try again',
      ),
    );

  const isGuardian = variant === 'guardian';
  const text: Record<Exclude<PushState, 'unavailable'>, string> = ar
    ? {
        on: 'الإشعارات شغالة على الجهاز ده.',
        off: isGuardian
          ? 'اعرف على طول لما ابنك يحضر أو يغيب، ولما الاشتراك يقرب يتجدد.'
          : 'خلّي الإشعارات المهمة اللي تخصك تظهر على شاشة موبايلك، حتى والمنصة مقفولة.',
        blocked: 'الإشعارات مقفولة للموقع ده. افتحها من إعدادات المتصفح وبعدين ارجع هنا.',
        'needs-install':
          'على الآيفون: دوس على زرار المشاركة، واختار "إضافة إلى الشاشة الرئيسية"، وافتح المنصة من هناك عشان تشغّل الإشعارات.',
      }
    : {
        on: 'Notifications are on for this device.',
        off: isGuardian
          ? 'Know right away when your child attends or is absent, and when a subscription is about to renew.'
          : 'Get the important notifications meant for you on your phone screen, even with the platform closed.',
        blocked:
          'Notifications are blocked for this site. Allow them in the browser settings, then come back.',
        'needs-install':
          'On iPhone: tap Share, choose "Add to Home Screen", and open the platform from there to turn notifications on.',
      };

  return (
    <section
      data-testid="push-card"
      data-variant={variant}
      data-state={state}
      className="relative flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-4 shadow-sm print:hidden"
    >
      <BellRing
        className={`h-5 w-5 shrink-0 ${isGuardian ? 'text-(--guardian-accent-text)' : 'text-(--accent-primary)'}`}
        aria-hidden
      />
      <div className={`min-w-0 flex-1 ${onClose ? 'max-sm:pe-6' : ''}`}>
        <h2 className="text-sm font-bold text-(--text-main)">
          {ar ? 'إشعارات على الموبايل' : 'Phone notifications'}
        </h2>
        <p className="mt-0.5 text-xs leading-relaxed text-(--text-muted)">{text[state]}</p>
      </div>
      {(state === 'on' || state === 'off') && (
        <button
          type="button"
          data-testid="push-toggle"
          onClick={() => void toggle()}
          disabled={isSaving}
          className={`rounded-xl px-4 py-2 text-xs font-bold max-sm:w-full disabled:opacity-50 ${
            state === 'on'
              ? 'border border-(--border-subtle) text-(--text-muted) hover:text-(--text-main)'
              : isGuardian
                ? 'bg-(--guardian-accent) text-(--guardian-accent-fg)'
                : 'bg-(--accent-primary) text-(--accent-primary-fg)'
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
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={ar ? 'مش دلوقتي' : 'Not now'}
          className="rounded-lg p-1.5 text-(--text-muted) hover:text-(--text-main) max-sm:absolute max-sm:end-2 max-sm:top-2"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
    </section>
  );
}
