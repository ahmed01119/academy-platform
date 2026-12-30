'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { LogOut, Sparkles, User as UserIcon } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { ThemeToggle } from './ThemeToggle';
import { LocaleToggle } from './LocaleToggle';
import { SportexusLogo } from './brand/SportexusLogo';
import { ProductTourModal } from './ProductTourModal';

/**
 * Header of the public pages (landing). The app's navigation lives in the sidebar only (owner decision 2026-11-28: no
 * two menus or switchers for the same thing); signed-in users never see the landing page except an account without
 * any role yet, which only needs its name and sign-out here.
 */
export function Navbar() {
  const { user, logout } = useAuth();
  const { t } = useLocale();
  const [isTourOpen, setIsTourOpen] = useState(false);

  return (
    <>
      <header
        dir="ltr"
        className="sticky top-0 z-50 w-full border-b border-(--border-app) bg-[var(--bg-base)]/90 backdrop-blur-md transition-colors"
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-3 sm:px-6 lg:px-8">
          <SportexusLogo href="/" size="md" className="min-w-0" compactOnMobile />

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <div className="flex items-center gap-1 sm:gap-1.5 border-e border-(--border-app) pe-1.5 sm:pe-3">
              <LocaleToggle />
              <ThemeToggle />
            </div>

            {user ? (
              <div className="flex items-center gap-2 sm:gap-3">
                <div className="hidden sm:flex items-center gap-1.5 rounded-lg bg-(--bg-surface-subtle) px-2.5 py-1.5 text-xs text-(--text-main)">
                  <UserIcon className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span className="font-medium truncate max-w-[140px]">{user.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  title={t('common.logout')}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/20 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t('common.logout')}</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <Link
                  href="/login"
                  aria-label={t('common.login')}
                  className="rounded-lg border border-(--border-app) px-2 sm:px-3 py-1.5 text-xs font-semibold text-(--text-main) hover:border-[var(--accent-primary)] hover:text-(--accent-primary) transition-all whitespace-nowrap"
                >
                  <span className="sm:hidden">{t('common.loginShort')}</span>
                  <span className="hidden sm:inline">{t('common.login')}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setIsTourOpen(true)}
                  aria-label={t('common.requestDemo')}
                  className="flex items-center gap-1 sm:gap-1.5 rounded-lg bg-(--accent-primary) px-2 sm:px-3.5 py-1.5 text-xs font-semibold text-(--accent-primary-fg) shadow-md shadow-(color:--accent-primary)/20 hover:opacity-90 transition-all whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {/* Phones get the short label so the header never runs past the screen edge. */}
                  <span className="sm:hidden">{t('common.requestDemoShort')}</span>
                  <span className="hidden sm:inline">{t('common.requestDemo')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      {/* Outside the header: its backdrop blur would trap a fixed overlay inside the bar. */}
      <ProductTourModal isOpen={isTourOpen} onClose={() => setIsTourOpen(false)} />
    </>
  );
}
