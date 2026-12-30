'use client';

import React, { useId, useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { ACADEMY_LOGO_TYPES } from '@academy/shared';
import { logoErrorMessage, prepareLogo } from '../prepare-logo';
import { AcademyMark } from './AcademyMark';

interface LogoPickerProps {
  academyName: string;
  /** The logo shown now: a data URL just picked, or the saved address. */
  value: string | null;
  /** Called with the prepared image, or null to remove it; a rejected promise shows an error. */
  onChange: (logo: string | null) => void | Promise<void>;
  isAr: boolean;
  disabled?: boolean;
}

/** Picks the academy's logo from the device and shows it as it will look in the app. */
export function LogoPicker({ academyName, value, onChange, isAr, disabled }: LogoPickerProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async (read: () => Promise<string | null>) => {
    setError(null);
    setIsBusy(true);
    try {
      await onChange(await read());
    } catch (err: unknown) {
      setError(logoErrorMessage(err, isAr));
    } finally {
      setIsBusy(false);
    }
  };

  const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same file can be chosen again
    if (file) void apply(() => prepareLogo(file));
  };

  const isDisabled = disabled || isBusy;
  return (
    <div>
      <div className="flex items-center gap-4">
        <AcademyMark
          name={academyName || (isAr ? 'أكاديمية' : 'Academy')}
          logoUrl={value}
          size="lg"
        />
        <div className="min-w-0 space-y-2">
          <label htmlFor={inputId} className="block text-xs font-semibold text-(--text-sub)">
            {isAr ? 'لوجو الأكاديمية' : 'Academy logo'}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            type="file"
            accept={ACADEMY_LOGO_TYPES.join(',')}
            onChange={onFile}
            disabled={isDisabled}
            className="sr-only"
            tabIndex={-1}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isDisabled}
              className="inline-flex items-center gap-1.5 rounded-xl border border-(--border-app) bg-(--bg-surface) px-3 py-2 text-xs font-bold text-(--text-main) hover:border-(--accent-primary) disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4 text-(--accent-primary)" />
              )}
              {value
                ? isAr
                  ? 'غيّر اللوجو'
                  : 'Change logo'
                : isAr
                  ? 'اختار صورة'
                  : 'Choose image'}
            </button>
            {value && (
              <button
                type="button"
                onClick={() => void apply(() => Promise.resolve(null))}
                disabled={isDisabled}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                {isAr ? 'شيل اللوجو' : 'Remove'}
              </button>
            )}
          </div>
          <p className="text-[11px] text-(--text-muted)">
            {isAr ? 'صورة PNG أو JPG أو WebP' : 'PNG, JPG or WebP'}
          </p>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-500">
          {error}
        </p>
      )}
    </div>
  );
}
