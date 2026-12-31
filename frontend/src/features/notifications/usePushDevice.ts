'use client';

import { useCallback, useEffect, useState } from 'react';
import { disablePush, enablePush, readPushState, type PushState } from './push';

/** Phone notifications of this device for the signed-in account, and the way to turn them on or off (from a tap). */
export function usePushDevice(locale: 'ar' | 'en') {
  const [state, setState] = useState<PushState>('unavailable');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    readPushState(locale).then(
      (s) => {
        if (!cancelled) setState(s);
      },
      // Not known now (offline, no session yet): nothing is offered until the next visit.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [locale]);

  /** Throws when it could not be changed. */
  const toggle = useCallback(async () => {
    setIsSaving(true);
    try {
      setState(state === 'on' ? await disablePush() : await enablePush(locale));
    } finally {
      setIsSaving(false);
    }
  }, [state, locale]);

  return { state, isSaving, toggle };
}
