'use client';

import React, { useEffect, useId, useState } from 'react';
import { Check, Loader2, Palette, RotateCcw } from 'lucide-react';
import { academyPalette } from '@academy/shared';
import { readLogoColor } from '../logo-color';

/** Ready colours for an academy whose logo has no clear colour. */
const PRESETS = [
  '#c8102e',
  '#e65100',
  '#f5b700',
  '#1b7f3b',
  '#00838f',
  '#0a3bff',
  '#6a1b9a',
  '#212121',
];
const FALLBACK = '#0a3bff';

interface BrandColorPickerProps {
  /** The colour kept now; null: the platform's colours. */
  value: string | null;
  logoUrl: string | null;
  /** Called with the chosen colour, or null for the platform's colours. */
  onChange: (color: string | null) => void | Promise<void>;
  isAr: boolean;
  disabled?: boolean;
  /** Settings: nothing changes until "Save colour" is pressed. Registration: each choice is taken at once. */
  confirm?: boolean;
}

/** Chooses the academy's colour: the one read from its logo, a ready one, or any other, with a preview. */
export function BrandColorPicker({
  value,
  logoUrl,
  onChange,
  isAr,
  disabled,
  confirm = false,
}: BrandColorPickerProps) {
  const inputId = useId();
  const [draft, setDraft] = useState(value);
  const [fromLogo, setFromLogo] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    let isCurrent = true;
    setFromLogo(null);
    if (logoUrl) void readLogoColor(logoUrl).then((color) => isCurrent && setFromLogo(color));
    return () => {
      isCurrent = false;
    };
  }, [logoUrl]);

  const save = async (color: string | null) => {
    setHasFailed(false);
    setIsSaving(true);
    try {
      await onChange(color);
    } catch {
      setHasFailed(true);
    } finally {
      setIsSaving(false);
    }
  };
  const choose = (color: string | null) => {
    setDraft(color);
    if (!confirm) void onChange(color);
  };

  const isDisabled = disabled || isSaving;
  const accent = draft ? academyPalette(draft).light : null;
  const swatch = (color: string, label: string) => (
    <button
      key={color}
      type="button"
      onClick={() => choose(color)}
      disabled={isDisabled}
      aria-label={label}
      aria-pressed={draft === color}
      title={label}
      style={{ backgroundColor: color, color: academyPalette(color).light.foreground }}
      className={`flex h-8 w-8 items-center justify-center rounded-full ring-1 ring-(--border-app) transition-transform hover:scale-110 disabled:opacity-50 cursor-pointer ${
        draft === color ? 'outline-2 outline-offset-2 outline-(--text-main)' : ''
      }`}
    >
      {draft === color && <Check className="h-4 w-4 drop-shadow" />}
    </button>
  );

  return (
    <div className="space-y-3" id="brand-color-picker">
      <div>
        <span className="flex items-center gap-1.5 text-xs font-semibold text-(--text-main)">
          <Palette className="h-4 w-4 text-(--accent-primary)" />
          {isAr ? 'لون الأكاديمية' : 'Academy colour'}
        </span>
        <p className="mt-1 text-[11px] text-(--text-muted)">
          {isAr
            ? 'هيظهر في المنصة كلها، وفي بوابة اللاعب وولي الأمر، والإيميلات.'
            : 'Used across the app, the player and guardian portals, and e-mails.'}
        </p>
      </div>

      {fromLogo && (
        <button
          type="button"
          id="btn-logo-color"
          onClick={() => choose(fromLogo)}
          disabled={isDisabled}
          className="inline-flex items-center gap-2 rounded-xl border border-(--border-app) bg-(--bg-surface) px-3 py-2 text-xs font-bold text-(--text-main) hover:border-(--accent-primary) disabled:opacity-50 transition-colors cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="h-4 w-4 rounded-full ring-1 ring-(--border-app)"
            style={{ backgroundColor: fromLogo }}
          />
          {isAr ? 'استخدم لون اللوجو' : 'Use the logo colour'}
        </button>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        {PRESETS.map((color) => swatch(color, color))}
        <label
          htmlFor={inputId}
          className="inline-flex items-center gap-2 rounded-xl border border-(--border-app) px-2.5 py-1.5 text-xs font-semibold text-(--text-main) cursor-pointer"
        >
          <input
            id={inputId}
            type="color"
            value={draft ?? FALLBACK}
            onChange={(e) => choose(e.target.value.toLowerCase())}
            disabled={isDisabled}
            className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
          />
          {isAr ? 'لون تاني' : 'Other'}
        </label>
        {draft && (
          <button
            type="button"
            onClick={() => choose(null)}
            disabled={isDisabled}
            className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-semibold text-(--text-muted) hover:text-(--text-main) disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {isAr ? 'ألوان سبورتكسس' : 'Sportexus colours'}
          </button>
        )}
      </div>

      {accent && (
        <div className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-(--border-app)">
          <span
            className="rounded-lg px-3 py-1.5 text-xs font-bold"
            style={{ backgroundColor: accent.accent, color: accent.foreground }}
          >
            {isAr ? 'شكل الأزرار' : 'Buttons'}
          </span>
          <span className="text-xs font-bold" style={{ color: accent.accent }}>
            {isAr ? 'شكل الروابط' : 'Links'}
          </span>
        </div>
      )}

      {confirm && draft !== value && (
        <button
          type="button"
          id="btn-save-color"
          onClick={() => void save(draft)}
          disabled={isDisabled}
          className="inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-(--accent-primary-fg) hover:brightness-110 disabled:opacity-50 cursor-pointer"
        >
          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {isAr ? 'احفظ اللون' : 'Save colour'}
        </button>
      )}
      {hasFailed && (
        <p role="alert" className="text-xs text-rose-500">
          {isAr ? 'اللون ماتحفظش، جرّب تاني' : 'The colour was not saved, try again'}
        </p>
      )}
    </div>
  );
}
