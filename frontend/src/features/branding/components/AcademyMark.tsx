'use client';

import React, { useEffect, useState } from 'react';
import { academyInitial } from '../academy-initial';

const SIZES = {
  sm: 'h-9 w-9 rounded-xl text-base',
  md: 'h-12 w-12 rounded-2xl text-xl',
  lg: 'h-20 w-20 rounded-3xl text-3xl sm:h-24 sm:w-24 sm:text-4xl',
} as const;

interface AcademyMarkProps {
  name: string;
  logoUrl?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}

/** The academy's logo, or its first letter when it has none (or the image fails to load). */
export function AcademyMark({ name, logoUrl, size = 'sm', className = '' }: AcademyMarkProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logoUrl]);
  const box = `flex shrink-0 items-center justify-center overflow-hidden ${SIZES[size]} ${className}`;

  if (logoUrl && !failed) {
    return (
      // White behind the logo in both themes: most logos are drawn for a light background.
      <span className={`${box} bg-white p-1 ring-1 ring-(--border-app)`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- already small, cached forever, any host */}
        <img
          src={logoUrl}
          alt=""
          className="h-full w-full object-contain"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${box} bg-linear-to-br from-(--brand-mark-from) to-(--brand-mark-to) font-black text-white`}
    >
      {academyInitial(name)}
    </span>
  );
}
