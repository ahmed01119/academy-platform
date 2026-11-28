'use client';

import React from 'react';
import { Building2, MapPin, UserCheck, Users } from 'lucide-react';
import type { PortalGroup } from '@academy/shared';
import { translateDataString } from '@/utils/data-translator';

interface MembershipSummaryProps {
  academyName: string;
  branchName?: string;
  groups?: PortalGroup[];
  /** Older API answers carry only the first group. */
  groupName?: string;
  headCoachName?: string;
  locale: string;
}

/**
 * Where a player belongs (owner decision 2026-11-28): academy, branch, every training group and its head coach. Shows
 * what is missing instead of inventing it ("not in a group yet").
 */
export function MembershipSummary({
  academyName,
  branchName,
  groups,
  groupName,
  headCoachName,
  locale,
}: MembershipSummaryProps) {
  const isAr = locale === 'ar';
  const show = (value?: string) => (value ? (isAr ? value : translateDataString(value, 'en')) : '');
  const list: PortalGroup[] =
    groups && groups.length > 0
      ? groups
      : groupName
        ? [{ id: 'primary', name: groupName, branchName, headCoachName }]
        : [];

  return (
    <section
      aria-label={isAr ? 'الأكاديمية والمجموعة' : 'Academy and group'}
      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
    >
      <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-(--text-muted)">
          <Building2 className="h-4 w-4 text-(--accent-primary)" />
          {isAr ? 'الأكاديمية' : 'Academy'}
        </div>
        <div className="mt-1 text-sm font-bold text-(--text-main)">{show(academyName)}</div>
      </div>
      <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-(--text-muted)">
          <MapPin className="h-4 w-4 text-(--accent-primary)" />
          {isAr ? 'الفرع' : 'Branch'}
        </div>
        <div className="mt-1 text-sm font-bold text-(--text-main)">
          {branchName ? show(branchName) : isAr ? 'لسه مش متحدد' : 'Not set yet'}
        </div>
      </div>
      <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-(--text-muted)">
          <Users className="h-4 w-4 text-(--accent-primary)" />
          {isAr ? 'المجموعة' : list.length > 1 ? 'Groups' : 'Group'}
        </div>
        {list.length === 0 ? (
          <div className="mt-1 text-sm font-bold text-(--text-main)">
            {isAr ? 'لسه مش في مجموعة' : 'Not in a group yet'}
          </div>
        ) : (
          <ul className="mt-1 space-y-1">
            {list.map((g) => (
              <li key={g.id} className="text-sm">
                <span className="font-bold text-(--text-main)">{show(g.name)}</span>
                {g.headCoachName && (
                  <span className="ms-1 inline-flex items-center gap-1 text-[11px] text-(--text-muted)">
                    <UserCheck className="h-3 w-3" />
                    {show(g.headCoachName)}
                  </span>
                )}
                {g.branchName && branchName && g.branchName !== branchName && (
                  <span className="ms-1 text-[11px] text-(--text-muted)">
                    ({show(g.branchName)})
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
