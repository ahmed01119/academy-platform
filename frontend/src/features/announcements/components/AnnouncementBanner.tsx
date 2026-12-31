import React from 'react';
import Link from 'next/link';
import { AlertTriangle, Gift, Megaphone, Wrench, X } from 'lucide-react';
import type { AnnouncementView } from '@academy/shared';
import { offerText, timeLeftText } from '../offer-text';

const STYLES: Record<AnnouncementView['type'], { icon: React.ElementType; box: string }> = {
  INFO: { icon: Megaphone, box: 'border-(--accent-primary)/40 bg-(--badge-bg)' },
  WARNING: { icon: AlertTriangle, box: 'border-amber-500/50 bg-amber-500/10' },
  MAINTENANCE: { icon: Wrench, box: 'border-sky-500/50 bg-sky-500/10' },
  CRITICAL: { icon: AlertTriangle, box: 'border-rose-500/50 bg-rose-500/10' },
};
const ICON_COLOR: Record<AnnouncementView['type'], string> = {
  INFO: 'text-(--accent-primary)',
  WARNING: 'text-amber-600 dark:text-amber-400',
  MAINTENANCE: 'text-sky-600 dark:text-sky-400',
  CRITICAL: 'text-rose-600 dark:text-rose-400',
};

export type BannerContent = Pick<
  AnnouncementView,
  'title' | 'message' | 'type' | 'buttonLabel' | 'buttonUrl' | 'offer' | 'endsAt'
>;

/** One announcement, the same on the landing page, inside the app and in the platform's preview. */
export function AnnouncementBanner({
  item,
  isAr,
  onDismiss,
}: {
  item: BannerContent;
  isAr: boolean;
  onDismiss?: () => void;
}) {
  const { icon: TypeIcon, box } = STYLES[item.type];
  const Icon = item.offer ? Gift : TypeIcon;
  const timeLeft = item.offer ? timeLeftText(item.endsAt, isAr) : null;
  const button =
    'inline-flex shrink-0 items-center justify-center rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-(--accent-primary-fg) hover:brightness-110';

  return (
    <article
      data-testid="announcement"
      className={`relative flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border p-4 text-start ${box} ${onDismiss ? 'pe-11' : ''}`}
    >
      <Icon aria-hidden className={`h-6 w-6 shrink-0 ${ICON_COLOR[item.type]}`} />
      <div className="min-w-0 flex-1 basis-56 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-extrabold text-(--text-main) break-words">{item.title}</h3>
          {item.offer && (
            <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
              {offerText(item.offer, isAr)}
            </span>
          )}
          {timeLeft && (
            <span className="rounded-full border border-amber-500/50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              {timeLeft}
            </span>
          )}
        </div>
        <p className="whitespace-pre-line break-words text-xs leading-relaxed text-(--text-muted)">
          {item.message}
        </p>
      </div>
      {item.buttonLabel &&
        item.buttonUrl &&
        (item.buttonUrl.startsWith('/') ? (
          <Link href={item.buttonUrl} className={button}>
            {item.buttonLabel}
          </Link>
        ) : (
          <a href={item.buttonUrl} target="_blank" rel="noopener noreferrer" className={button}>
            {item.buttonLabel}
          </a>
        ))}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={isAr ? 'إخفاء الإعلان' : 'Dismiss the announcement'}
          className="absolute end-2 top-2 rounded-lg p-1.5 text-(--text-muted) hover:text-(--text-main)"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </article>
  );
}
