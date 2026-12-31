'use client';

import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, Zap } from 'lucide-react';
import { SportexusLogo } from '../../components/brand/SportexusLogo';
import { useLocale } from '@/contexts/locale-context';
import { hasRosterCopy } from '@/features/attendance/offline-quick';

export default function OfflinePage() {
  const { locale } = useLocale();
  const [canTakeAttendance, setCanTakeAttendance] = useState(false);
  useEffect(() => setCanTakeAttendance(hasRosterCopy()), []);

  return (
    <div className="min-h-screen bg-(--bg-base) text-(--text-main) flex flex-col items-center justify-center p-4 relative overflow-hidden animate-fade-in">
      {/* Background ambient decorative glow */}
      <div className="absolute top-1/4 start-1/2 -translate-x-1/2 w-96 h-96 bg-(--accent-primary)/5 rounded-full blur-3xl pointer-events-none" />

      <main className="w-full max-w-md mx-auto text-center relative z-10">
        <div className="rounded-3xl border border-(--border-app) bg-(--bg-surface)/95 p-8 sm:p-10 shadow-float backdrop-blur-xl relative overflow-hidden animate-scale-up flex flex-col items-center">
          <SportexusLogo size="lg" className="mb-6" />

          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-(--text-muted) shadow-inner">
            <WifiOff className="h-7 w-7 text-[var(--accent-primary)] animate-pulse-live" />
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-(--text-main) mb-3">
            {locale === 'en' ? 'You are currently offline' : 'أنت غير متصل بالإنترنت'}
          </h1>
          <p className="text-sm font-semibold text-[var(--accent-primary)] mb-4">
            {locale === 'en'
              ? 'Check your connection or work offline'
              : 'تحقق من اتصالك أو تابع العمل دون اتصال'}
          </p>

          <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-4 text-xs text-(--text-muted) space-y-2 mb-6 text-start">
            <p className="leading-relaxed">
              ⚡{' '}
              <strong className="text-(--text-main)">
                {locale === 'en' ? 'Offline Operations:' : 'العمليات دون اتصال:'}
              </strong>{' '}
              {locale === 'en'
                ? 'Quick attendance & evaluation drafts remain cached locally and sync automatically when reconnected.'
                : 'يمكنك تسجيل الحضور ومسودات التقييم محلياً وسيتم المزامنة تلقائياً عند عودة الاتصال.'}
            </p>
          </div>

          {canTakeAttendance && (
            // A full page load: the service worker answers it from the copy on the device.
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a
              href="/attendance/branch"
              className="mb-3 w-full flex items-center justify-center gap-2 rounded-xl border border-(--accent-primary) px-5 py-3 text-sm font-bold text-(--accent-primary)"
            >
              <Zap className="h-4 w-4" />
              <span>{locale === 'en' ? 'Take attendance offline' : 'سجّل الحضور من غير نت'}</span>
            </a>
          )}
          <button
            type="button"
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-(--accent-primary) px-5 py-3 text-sm font-bold text-(--accent-primary-fg) shadow-sm hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer"
            onClick={() => window.location.reload()}
          >
            <RefreshCw className="h-4 w-4" />
            <span>{locale === 'en' ? 'Retry Connection' : 'إعادة المحاولة'}</span>
          </button>
        </div>
      </main>
    </div>
  );
}
