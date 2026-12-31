'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { PushNotificationsCard } from './PushNotificationsCard';

const CLOSED_KEY = 'sportexus_push_prompt_closed';

/**
 * Offers phone notifications to everyone who is signed in (owner request 2026-12-31), until this device has them or
 * the offer is closed; afterwards they are turned on or off from the bell. The guardian's home has its own card.
 */
export function PushPrompt() {
  const { user } = useAuth();
  const { locale } = useLocale();
  const pathname = usePathname();
  // Hidden until the device has answered, so it never flashes for someone who closed it.
  const [isClosed, setIsClosed] = useState(true);

  useEffect(() => {
    try {
      setIsClosed(localStorage.getItem(CLOSED_KEY) === '1');
    } catch {
      setIsClosed(false);
    }
  }, []);

  if (!user || pathname === '/guardian') return null;

  const close = () => {
    setIsClosed(true);
    try {
      localStorage.setItem(CLOSED_KEY, '1');
    } catch {
      // Private browsing: hidden until the page is reloaded.
    }
  };

  // Mounted even when closed: a device that is on is saved again for the account that is signed in now.
  return (
    <PushNotificationsCard
      key={user.id}
      ar={locale === 'ar'}
      variant="prompt"
      isHidden={isClosed}
      onClose={close}
    />
  );
}
