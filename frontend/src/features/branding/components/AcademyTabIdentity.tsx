'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { academyPalette } from '@academy/shared';
import { useAuth } from '@/contexts/auth-context';
import { academyIconPath, logoIdOf, manifestPath } from '@/lib/pwa/app-manifest';
import { useAcademyIdentity } from '../brand-context';

/** One attribute of an element in <head> that names the platform. React owns the elements, so only values change. */
type HeadChange = { selector: string; attribute: string; value: string };

/**
 * The browser tab, and the app installed from it on a phone, carry the academy's name and logo while someone is inside
 * it, portals included. Without a logo the Sportexus icon stays, under the academy's name.
 */
export function AcademyTabIdentity() {
  const identity = useAcademyIdentity();
  const { activeTenant } = useAuth();
  const pathname = usePathname();
  const name = identity?.name;
  const logoUrl = identity?.logoUrl ?? null;
  const color = identity?.color ?? null;
  // Platform staff look into many academies: their installed app stays the platform's.
  const isVisit = !identity?.portal && Boolean(activeTenant?.platformView);

  useEffect(() => {
    if (!name) return;
    const changes: HeadChange[] = [];
    if (logoUrl) changes.push({ selector: 'link[rel="icon"]', attribute: 'href', value: logoUrl });
    if (!isVisit) {
      const logoId = logoIdOf(logoUrl);
      changes.push(
        {
          selector: 'link[rel="manifest"]',
          attribute: 'href',
          value: manifestPath({ name, logoId, color }),
        },
        { selector: 'meta[name="apple-mobile-web-app-title"]', attribute: 'content', value: name },
      );
      if (logoId) {
        changes.push({
          selector: 'link[rel="apple-touch-icon"]',
          attribute: 'href',
          value: academyIconPath(logoId, 180),
        });
      }
    }
    if (color) {
      changes.push({
        selector: 'meta[name="theme-color"]',
        attribute: 'content',
        value: academyPalette(color).light.accent,
      });
    }

    let platformTitle = document.title;
    const originals = new Map<Element, Map<string, string | null>>();
    const set = (element: Element, attribute: string, value: string | null) => {
      const saved = originals.get(element) ?? new Map<string, string | null>();
      if (!saved.has(attribute)) saved.set(attribute, element.getAttribute(attribute));
      originals.set(element, saved);
      if (value === null) element.removeAttribute(attribute);
      else element.setAttribute(attribute, value);
    };
    const apply = () => {
      if (document.title !== name) {
        platformTitle = document.title;
        document.title = name;
      }
      for (const { selector, attribute, value } of changes) {
        for (const element of document.querySelectorAll(selector)) {
          if (element.getAttribute(attribute) === value) continue;
          set(element, attribute, value);
          // The declared type and sizes describe the platform's icon.
          if (selector === 'link[rel="icon"]') set(element, 'type', null);
        }
      }
    };
    apply();
    // Next.js writes the page's own head after this effect when a page is opened directly or reloaded.
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      document.title = platformTitle;
      for (const [element, saved] of originals) {
        for (const [attribute, value] of saved) {
          if (value === null) element.removeAttribute(attribute);
          else element.setAttribute(attribute, value);
        }
      }
    };
  }, [name, logoUrl, color, isVisit, pathname]);

  return null;
}
