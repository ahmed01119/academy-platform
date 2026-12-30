'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { applyBrandColor } from './brand-colors';

export type PortalKind = 'PLAYER' | 'GUARDIAN';

/** The academy whose name, logo and colour the app carries. */
export interface AcademyIdentity {
  name: string;
  logoUrl: string | null;
  color: string | null;
  /** Set when it comes from a player's or guardian's portal rather than a staff membership. */
  portal: PortalKind | null;
}

interface BrandContextValue {
  identity: AcademyIdentity | null;
  /** The portal page on screen (null when it closes). */
  showPortal: (identity: AcademyIdentity | null) => void;
}

const BrandContext = createContext<BrandContextValue>({
  identity: null,
  showPortal: () => undefined,
});

/** The last academy a player or guardian opened, so their other pages (account...) and next visit keep it. */
const PORTAL_IDENTITY_KEY = 'sportexus_portal_academy';

function readPortalIdentity(userId: string): AcademyIdentity | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PORTAL_IDENTITY_KEY) ?? 'null') as {
      userId: string;
      identity: AcademyIdentity;
    } | null;
    return saved?.userId === userId && saved.identity?.name ? saved.identity : null;
  } catch {
    return null;
  }
}

function writePortalIdentity(userId: string | null, identity: AcademyIdentity | null): void {
  try {
    if (userId && identity) {
      localStorage.setItem(PORTAL_IDENTITY_KEY, JSON.stringify({ userId, identity }));
    } else {
      localStorage.removeItem(PORTAL_IDENTITY_KEY);
    }
  } catch {
    // Storage unavailable: the platform's look shows until the portal loads.
  }
}

/**
 * Decides whose identity the app carries: the portal page on screen, then the academy the user works in, then the
 * academy a player or guardian last opened. Nobody signed in: the platform's own.
 */
export function AcademyBrandProvider({ children }: { children: React.ReactNode }) {
  const { user, activeTenant, isLoading } = useAuth();
  const userId = user?.id ?? null;
  const [openPortal, setOpenPortal] = useState<AcademyIdentity | null>(null);
  const [lastPortal, setLastPortal] = useState<AcademyIdentity | null>(null);

  useEffect(() => {
    if (userId) setLastPortal(readPortalIdentity(userId));
    else if (!isLoading) {
      setLastPortal(null);
      writePortalIdentity(null, null);
    }
  }, [userId, isLoading]);

  useEffect(() => {
    if (!openPortal || !userId) return;
    setLastPortal(openPortal);
    writePortalIdentity(userId, openPortal);
  }, [openPortal, userId]);

  const tenantName = activeTenant?.tenantName;
  const tenantLogoUrl = activeTenant?.tenantLogoUrl ?? null;
  const tenantColor = activeTenant?.tenantBrandColor ?? null;
  const identity = useMemo<AcademyIdentity | null>(() => {
    if (!userId) return null;
    if (openPortal) return openPortal;
    if (tenantName) {
      return { name: tenantName, logoUrl: tenantLogoUrl, color: tenantColor, portal: null };
    }
    return lastPortal;
  }, [userId, openPortal, lastPortal, tenantName, tenantLogoUrl, tenantColor]);

  // Until the session is known, the colours applied before the first paint stay.
  const color = identity?.color ?? null;
  const isKnown = identity !== null || !isLoading;
  useEffect(() => {
    if (isKnown) applyBrandColor(color);
  }, [color, isKnown]);

  const value = useMemo(() => ({ identity, showPortal: setOpenPortal }), [identity]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

/** Where the academy's name and logo lead: a player or guardian to their portal, staff to the dashboard. */
export function portalHome(portal: PortalKind | null): string {
  if (portal === 'PLAYER') return '/player';
  return portal === 'GUARDIAN' ? '/guardian' : '/dashboard';
}

/** The academy the app carries now; null: the platform's own look. */
export function useAcademyIdentity(): AcademyIdentity | null {
  return useContext(BrandContext).identity;
}

/** What the portal pages receive about an academy. */
interface PortalAcademy {
  tenantName: string;
  tenantLogoUrl?: string | null;
  tenantBrandColor?: string | null;
}

/** Called by a portal page: while it is open the whole app carries this academy (a guardian's selected child's). */
export function usePortalAcademy(
  academy: PortalAcademy | null | undefined,
  portal: PortalKind,
): void {
  const { showPortal } = useContext(BrandContext);
  const name = academy?.tenantName;
  const logoUrl = academy?.tenantLogoUrl ?? null;
  const color = academy?.tenantBrandColor ?? null;
  useEffect(() => {
    if (name) showPortal({ name, logoUrl, color, portal });
  }, [name, logoUrl, color, portal, showPortal]);
  // Only when the page closes: choosing another child must not flash the platform's look in between.
  useEffect(() => () => showPortal(null), [showPortal]);
}
