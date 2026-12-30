'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, RefreshCw, SwitchCamera } from 'lucide-react';

type NativeDetector = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};
type NativeDetectorConstructor = new (options: { formats: string[] }) => NativeDetector;

interface QrCameraScannerProps {
  locale: string;
  /** Called with each decoded code (the same code is not repeated within 2 seconds). */
  onCode: (code: string) => void;
}

/**
 * Camera QR reader used by quick attendance (QR merged into it, owner decision 2026-12-28): the browser's own
 * BarcodeDetector where available, jsQR on a canvas otherwise, plus a typed-code fallback when there is no camera.
 */
export function QrCameraScanner({ locale, onCode }: QrCameraScannerProps) {
  const isAr = locale === 'ar';
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runRef = useRef(0);
  const lastRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');

  const emit = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      const now = Date.now();
      if (lastRef.current.code === code && now - lastRef.current.at < 2000) return;
      lastRef.current = { code, at: now };
      onCode(code);
    },
    [onCode],
  );

  const stop = useCallback(() => {
    runRef.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    const run = ++runRef.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          isAr ? 'المتصفح ده مش بيدعم الكاميرا' : 'This browser has no camera access',
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      if (run !== runRef.current || !videoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      videoRef.current.setAttribute('playsinline', 'true');
      await videoRef.current.play();
      setActive(true);
    } catch (err) {
      if (run !== runRef.current) return;
      // A message in the screen's language (the browser's own text is often English and technical).
      const name = (err as { name?: string })?.name;
      setError(
        name === 'NotAllowedError'
          ? isAr
            ? 'الكاميرا مقفولة: اسمح للموقع باستخدامها من إعدادات المتصفح، أو اكتب كود الكارت.'
            : 'Camera blocked: allow it in the browser settings, or type the card code.'
          : isAr
            ? 'الكاميرا مش متاحة على الجهاز ده. اكتب كود الكارت تحت، أو علّم بالضغط على الاسم.'
            : 'No camera available here. Type the card code below, or tap the names.',
      );
      setActive(false);
    }
  }, [facingMode, isAr]);

  useEffect(() => {
    void start();
    return stop;
  }, [start, stop]);

  // Decode frames while the camera runs.
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let busy = false;
    const Detector =
      typeof window !== 'undefined' && 'BarcodeDetector' in window
        ? (window as unknown as { BarcodeDetector: NativeDetectorConstructor }).BarcodeDetector
        : null;
    const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
    const tick = async () => {
      const video = videoRef.current;
      if (!busy && video && video.readyState === video.HAVE_ENOUGH_DATA) {
        busy = true;
        try {
          if (detector) {
            const found = await detector.detect(video);
            if (found[0]?.rawValue) emit(found[0].rawValue);
          } else if (canvasRef.current) {
            const canvas = canvasRef.current;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              canvas.width = video.videoWidth || 640;
              canvas.height = video.videoHeight || 480;
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(img.data, img.width, img.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) emit(code.data);
            }
          }
        } catch {
          // A dropped frame is fine; the next one is read.
        } finally {
          busy = false;
        }
      }
      frame = requestAnimationFrame(() => void tick());
    };
    frame = requestAnimationFrame(() => void tick());
    return () => cancelAnimationFrame(frame);
  }, [active, emit]);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3]">
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
        <canvas ref={canvasRef} className="hidden" />
        {active && (
          <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-emerald-400/80" />
        )}
        {!active && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-white/80">
            <Camera className="h-6 w-6" />
            {error ?? (isAr ? 'جارٍ تشغيل الكاميرا...' : 'Starting the camera...')}
            {error && (
              <button
                type="button"
                onClick={() => void start()}
                className="mt-1 inline-flex items-center gap-1 rounded-lg border border-white/40 px-3 py-1.5 font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isAr ? 'حاول تاني' : 'Try again'}
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            stop();
            setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'));
          }}
          aria-label={isAr ? 'تبديل الكاميرا' : 'Switch camera'}
          className="absolute bottom-2 end-2 rounded-full bg-black/60 p-2 text-white"
        >
          <SwitchCamera className="h-4 w-4" />
        </button>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          emit(typed);
          setTyped('');
        }}
      >
        <input
          id="quick-scan-code"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={isAr ? 'أو اكتب كود الكارت' : 'Or type the card code'}
          dir="ltr"
          className="flex-1 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-2 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)"
        />
        <button
          type="submit"
          className="rounded-xl bg-(--accent-primary) px-3 py-2 text-xs font-bold text-(--accent-primary-fg)"
        >
          {isAr ? 'سجّل' : 'Add'}
        </button>
      </form>
    </div>
  );
}
