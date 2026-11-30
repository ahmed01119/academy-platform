'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { RotateCcw, Sparkles } from 'lucide-react';
import { Modal } from './ui/Modal';
import { useLocale } from '@/contexts/locale-context';

/** The narrated product tour (Arabic voice-over, Arabic captions), served from /public/media. */
export const PRODUCT_TOUR_VIDEO = '/media/sportexus-tour.mp4';
const PRODUCT_TOUR_POSTER = '/media/sportexus-tour-poster.jpg';
const PRODUCT_TOUR_CAPTIONS = '/media/sportexus-tour.ar.vtt';

interface ProductTourModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * "Request a demo" opens the narrated tour of the platform; when it ends (or at any time from the footer) the visitor
 * is offered the academy application (/register), which is how an academy actually joins (owner request 2026-11-30).
 */
export function ProductTourModal({ isOpen, onClose }: ProductTourModalProps) {
  const { t } = useLocale();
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-(--accent-primary) px-4 py-2 text-sm font-semibold text-white hover:opacity-90 transition-opacity"
          >
            <Sparkles className="h-4 w-4" />
            {t('landing.tourRegisterCta')}
          </Link>
        </div>
      }
    >
      {/* 16:9, but never taller than ~60% of the screen, so the actions below stay visible on laptop screens. */}
      <div className="relative mx-auto w-full max-w-[calc(60vh*16/9)] overflow-hidden rounded-2xl bg-black aspect-video">
        <video
          ref={videoRef}
          className="h-full w-full"
          src={PRODUCT_TOUR_VIDEO}
          poster={PRODUCT_TOUR_POSTER}
          controls
          autoPlay
          playsInline
          preload="metadata"
          onPlay={() => setHasEnded(false)}
          onEnded={() => setHasEnded(true)}
        >
          <track
            kind="captions"
            src={PRODUCT_TOUR_CAPTIONS}
            srcLang="ar"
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-(--accent-primary) px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition-opacity"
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
