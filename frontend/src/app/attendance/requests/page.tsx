'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ClipboardCheck, X } from 'lucide-react';
import {
  Permission,
  type AttendanceChangeRequestItem,
  type AttendanceChangeRequestStatus,
} from '@academy/shared';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import type { AccessRule } from '@/lib/auth/access-rules';
import { apiClient } from '@/api/client';
import { getErrorMessage } from '@/lib/http/api-error';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState, ErrorState, PageHeader, useToast } from '@/components/ui';
import { PageSkeleton } from '@/components/ui/skeleton';

const PAGE_ACCESS: AccessRule = { anyOf: [Permission.ATTENDANCE_MARK] };

const STATUS_LABEL: Record<string, { ar: string; en: string }> = {
  PRESENT: { ar: 'حاضر', en: 'Present' },
  LATE: { ar: 'متأخر', en: 'Late' },
  ABSENT: { ar: 'غائب', en: 'Absent' },
  EXCUSED: { ar: 'معذور', en: 'Excused' },
  UNMARKED: { ar: 'مش متسجل', en: 'Not recorded' },
};

/**
 * Attendance change requests (owner decisions 2026-12-28): a coach without the permission asks to change a closed
 * session with a reason; an admin or the owner approves or rejects it here. A coach sees his own requests and how they
 * were decided.
 */
export default function AttendanceRequestsPage() {
  const { user, activeTenant, isLoading } = useAuth();
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { toast } = useToast();
  useAccessGuard(PAGE_ACCESS);
  // The owner and the admins decide (owner decision 2026-12-28); a coach sees his own requests.
  const isOwner = activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const [filter, setFilter] = useState<AttendanceChangeRequestStatus | ''>('PENDING');
  const [items, setItems] = useState<AttendanceChangeRequestItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setItems(await apiClient.attendance.listChangeRequests(filter || undefined));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, isAr ? 'تعذر تحميل الطلبات' : 'Could not load the requests'));
    }
  }, [filter, isAr]);

  useEffect(() => {
    if (user && activeTenant) void load();
  }, [user, activeTenant, load]);

  const decide = async (item: AttendanceChangeRequestItem, approve: boolean) => {
    setBusyId(item.id);
    try {
      const note = notes[item.id]?.trim() || undefined;
      if (approve) await apiClient.attendance.approveChangeRequest(item.id, note);
      else await apiClient.attendance.rejectChangeRequest(item.id, note);
      toast.success(
        approve
          ? isAr
            ? 'اتوافق على الطلب واتعدل الحضور'
            : 'Approved; the attendance was changed'
          : isAr
            ? 'اترفض الطلب'
            : 'Rejected',
      );
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر حفظ القرار' : 'Could not save the decision'));
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading || !user) {
    return (
      <AppShell>
        <PageSkeleton variant="list" />
      </AppShell>
    );
  }

  const label = (s: string) => (isAr ? STATUS_LABEL[s]?.ar : STATUS_LABEL[s]?.en) ?? s;
  const tabs: Array<{ id: AttendanceChangeRequestStatus | ''; ar: string; en: string }> = [
    { id: 'PENDING', ar: 'مستني', en: 'Pending' },
    { id: 'APPROVED', ar: 'اتوافق عليه', en: 'Approved' },
    { id: 'REJECTED', ar: 'مرفوض', en: 'Rejected' },
    { id: '', ar: 'الكل', en: 'All' },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        <PageHeader
          title={isAr ? 'طلبات تعديل الحضور' : 'Attendance change requests'}
          description={
            isOwner
              ? isAr
                ? 'طلبات المدربين لتعديل حصص مقفولة. راجع كل طلب ووافق أو ارفض.'
                : "Coaches' requests to change closed sessions. Review each one."
              : isAr
                ? 'طلباتك لتعديل حصص مقفولة، وقرار الإدارة فيها.'
                : 'Your requests to change closed sessions, and the decision on them.'
          }
          icon={ClipboardCheck}
        />

        <div
          className="flex gap-2 overflow-x-auto"
          role="group"
          aria-label={isAr ? 'الحالة' : 'Status'}
        >
          {tabs.map((t) => (
            <button
              key={t.id || 'all'}
              type="button"
              aria-pressed={filter === t.id}
              onClick={() => {
                setFilter(t.id);
                setItems(null);
              }}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                filter === t.id
                  ? 'border-(--accent-primary) bg-(--accent-primary) text-(--accent-primary-fg)'
                  : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-main)'
              }`}
            >
              {isAr ? t.ar : t.en}
            </button>
          ))}
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : items === null ? (
          <PageSkeleton variant="list" />
        ) : items.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title={isAr ? 'مفيش طلبات' : 'No requests'}
            description={
              isAr
                ? 'أي طلب تعديل لحصة مقفولة هيظهر هنا.'
                : 'Change requests for closed sessions appear here.'
            }
          />
        ) : (
          <ul className="space-y-3">
            {items.map((r) => (
              <li
                key={r.id}
                data-request-id={r.id}
                className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-4 shadow-sm space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-(--text-main)">{r.playerName}</div>
                    <div className="text-xs text-(--text-muted)">
                      {r.groupName} · {r.branchName} ·{' '}
                      <bdi>
                        {r.sessionDate} {r.startTime}
                      </bdi>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      r.status === 'PENDING'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : r.status === 'APPROVED'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/15 text-rose-600'
                    }`}
                  >
                    {tabs.find((t) => t.id === r.status)?.[isAr ? 'ar' : 'en']}
                  </span>
                </div>
                <div className="text-xs text-(--text-main)">
                  <span className="font-semibold">{label(r.currentStatus)}</span>
                  {' ← '}
                  <span className="font-bold text-(--accent-primary)">
                    {label(r.requestedStatus)}
                  </span>
                </div>
                <p className="rounded-xl bg-(--bg-surface-subtle) p-2.5 text-xs text-(--text-main)">
                  {r.reason ?? (
                    <span className="text-(--text-muted)">
                      {isAr ? 'من غير سبب' : 'No reason given'}
                    </span>
                  )}
                  {r.requestedByName && (
                    <span className="block mt-1 text-(--text-muted)">
                      {isAr ? 'من: ' : 'From: '}
                      {r.requestedByName}
                    </span>
                  )}
                </p>
                {r.status !== 'PENDING' && (r.decidedByName || r.decisionNote) && (
                  <p className="text-xs text-(--text-muted)">
                    {isAr ? 'القرار: ' : 'Decided by: '}
                    {r.decidedByName}
                    {r.decisionNote ? ` · ${r.decisionNote}` : ''}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/attendance/sessions/${r.sessionId}`}
                    className="text-xs font-semibold text-(--accent-primary) hover:underline"
                  >
                    {isAr ? 'كشف الحصة' : 'Session sheet'}
                  </Link>
                  {isOwner && r.status === 'PENDING' && (
                    <>
                      <input
                        aria-label={isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'}
                        placeholder={isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'}
                        value={notes[r.id] ?? ''}
                        onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                        className="min-w-0 flex-1 rounded-lg border border-(--border-subtle) bg-(--bg-surface-subtle) px-2.5 py-1.5 text-xs text-(--text-main) outline-none"
                      />
                      <button
                        type="button"
                        data-testid={`approve-${r.id}`}
                        disabled={busyId === r.id}
                        onClick={() => void decide(r, true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {isAr ? 'موافقة' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        data-testid={`reject-${r.id}`}
                        disabled={busyId === r.id}
                        onClick={() => void decide(r, false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 px-3 py-1.5 text-xs font-bold text-rose-600 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        {isAr ? 'رفض' : 'Reject'}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
