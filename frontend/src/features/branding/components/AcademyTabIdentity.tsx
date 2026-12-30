'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';

/** The browser tab carries the academy's name and logo while someone works inside it. */
export function AcademyTabIdentity() {
  const { activeTenant } = useAuth();
  const pathname = usePathname();
  const name = activeTenant?.tenantName;
  const logoUrl = activeTenant?.tenantLogoUrl;

  useEffect(() => {
    if (!name) return;
    const previousTitle = document.title;
    document.title = name;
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
      document.title = previousTitle;
      for (const { icon, href, type } of previous) {
        icon.href = href;
        if (type) icon.type = type;
      }
    };
  }, [name, logoUrl, pathname]);

  return null;
}
