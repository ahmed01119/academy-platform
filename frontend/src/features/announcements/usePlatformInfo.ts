'use client';

import { useEffect, useState } from 'react';
import type { PublicPlatformInfo } from '@academy/shared';
import { announcementsApi } from './api';

/** Plans and offers for visitors. Null while loading or when they could not be loaded: the page stands without them. */
export function usePlatformInfo(): PublicPlatformInfo | null {
  const [info, setInfo] = useState<PublicPlatformInfo | null>(null);
  useEffect(() => {
    let isCurrent = true;
    announcementsApi
      .getPlatformInfo()
      .then((next) => {
        if (isCurrent) setInfo(next);
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, []);
  return info;
}
