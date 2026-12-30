'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAcademyIdentity } from '../brand-context';

/** The browser tab carries the academy's name and logo while someone is inside it, portals included. */
export function AcademyTabIdentity() {
  const identity = useAcademyIdentity();
  const pathname = usePathname();
  const name = identity?.name;
  const logoUrl = identity?.logoUrl;

  useEffect(() => {
    if (!name) return;
    let platformTitle = document.title;
    const keepName = () => {
      if (document.title === name) return;
      platformTitle = document.title;
      document.title = name;
    };
    keepName();
    // Next.js writes the page's own title after this effect when a page is opened directly or reloaded.
    const titleWatch = new MutationObserver(keepName);
    titleWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
    // Only the address of the existing icons changes: React owns the elements themselves.
    const icons = logoUrl
      ? Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
      : [];
    const previous = icons.map((icon) => ({ icon, href: icon.href, type: icon.type }));
    for (const icon of icons) {
      icon.removeAttribute('type');
      icon.href = logoUrl!;
    }
    return () => {
      titleWatch.disconnect();
      document.title = platformTitle;
      for (const { icon, href, type } of previous) {
        icon.href = href;
        if (type) icon.type = type;
      }
    };
  }, [name, logoUrl, pathname]);

  return null;
}
