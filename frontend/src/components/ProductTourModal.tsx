'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { RotateCcw, Sparkles } from 'lucide-react';
import { Modal } from './ui/Modal';
import { useLocale } from '@/contexts/locale-context';

export type TourLanguage = 'ar' | 'en';

/**
 * The narrated product tour, one cut per interface language (owner request 2026-11-30): the Arabic cut is narrated in
 * Modern Standard Arabic over the Arabic interface, the English cut in English over the English one. Each has its own
 * poster and captions in /public/media.
 */
export function productTourMedia(language: TourLanguage) {
  return {
    video: `/media/sportexus-tour.${language}.mp4`,
    poster: `/media/sportexus-tour-poster.${language}.jpg`,
    captions: `/media/sportexus-tour.${language}.vtt`,
  };
}

interface ProductTourModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * "Request a demo" opens the narrated tour of the platform; when it ends (or at any time from the footer) the visitor
 * is offered the academy application (/register), which is how an academy actually joins (owner request 2026-11-30).
 */
export function ProductTourModal({ isOpen, onClose }: ProductTourModalProps) {
  const { t, locale } = useLocale();
  const language: TourLanguage = locale === 'ar' ? 'ar' : 'en';
  const media = productTourMedia(language);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [hasEnded, setHasEnded] = useState(false);

  const close = () => {
    setHasEnded(false);
    onClose();
  };

  const replay = () => {
    setHasEnded(false);
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    void video.play().catch(() => {});
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      size="full"
      title={t('landing.tourTitle')}
      description={t('landing.tourDesc')}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={close}
            className="rounded-xl border border-(--border-app) px-4 py-2 text-sm font-semibold text-(--text-main) hover:bg-(--bg-surface-subtle) transition-colors"
          >
            {t('landing.tourClose')}
          </button>
          <Link
            href="/register"
            onClick={close}
            className="inline-flex items-center gap-1.5 rounded-xl bg-(--accent-primary) px-4 py-2 text-sm font-semibold text-(--accent-primary-fg) hover:opacity-90 transition-opacity"
          >
            <Sparkles className="h-4 w-4" />
            {t('landing.tourRegisterCta')}
          </Link>
        </div>
      }
    >
      {/* 16:9, but never taller than ~60% of the screen, so the actions below stay visible on laptop screens. */}
      <div className="relative mx-auto w-full max-w-[calc(60vh*16/9)] overflow-hidden rounded-2xl bg-black aspect-video">
        {/* Keyed by language: switching the interface language while open loads the other cut from the start. */}
        <video
          key={language}
          ref={videoRef}
          className="h-full w-full"
          src={media.video}
          poster={media.poster}
          controls
          autoPlay
          playsInline
          preload="metadata"
          onPlay={() => setHasEnded(false)}
          onEnded={() => setHasEnded(true)}
        >
          <track
            kind="captions"
            src={media.captions}
            srcLang={language}
            label={t('landing.tourCaptions')}
          />
        </video>

        {hasEnded && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 p-6 text-center animate-fade-in">
            <p className="text-lg sm:text-2xl font-bold text-white">{t('landing.tourEndTitle')}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link
                href="/register"
                onClick={close}
                className="inline-flex items-center gap-1.5 rounded-xl bg-(--accent-primary) px-5 py-2.5 text-sm font-semibold text-(--accent-primary-fg) hover:opacity-90 transition-opacity"
              >
                <Sparkles className="h-4 w-4" />
                {t('landing.tourRegisterCta')}
              </Link>
              <button
                type="button"
                onClick={replay}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/40 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
                {t('landing.tourReplay')}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
