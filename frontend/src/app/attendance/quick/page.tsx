'use client';

import { AttendanceListSkeleton } from '@/components/ui/skeleton';
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { Permission } from '@academy/shared';
import type { AccessRule } from '@/lib/auth/access-rules';
import { AppShell } from '../../../components/layout/AppShell';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import {
  attendanceWindowErrorMessage,
  useAttendanceWindow,
  windowNotice,
} from '@/features/attendance/attendance-window';
import { api } from '@/api/client';
import { offlineStore } from '@/utils/offline-attendance-store';
import type { AttendanceStatus, SessionDetails, SessionSummary } from '@academy/shared';
import {
  CheckCircle2,
  Clock4,
  XCircle,
  HelpCircle,
  QrCode,
  Search,
  Check,
  RefreshCw,
  Zap,
  ArrowRight,
  ArrowLeft,
  WifiOff,
} from 'lucide-react';
import { useLocale } from '@/contexts/locale-context';
import { localDateString } from '@/lib/dates';

/** Who may open this page (permission matrix; the API enforces the same permissions). */
const PAGE_ACCESS: AccessRule = { anyOf: [Permission.ATTENDANCE_MARK] };

function QuickAttendanceContent() {
  const searchParams = useSearchParams();
  const initialSessionId = searchParams.get('sessionId') || '';
  const { user, activeTenant } = useAuth();
  const { locale, isRtl } = useLocale();
  const { toast } = useToast();

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(initialSessionId);
  const [sessionDetails, setSessionDetails] = useState<SessionDetails | null>(null);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [isBulkMarking, setIsBulkMarking] = useState(false);
  const [pendingPlayerIds, setPendingPlayerIds] = useState<Set<string>>(new Set());

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | 'ALL'>('ALL');
  const [isOnline, setIsOnline] = useState(true);
  // Attendance is taken only inside the session's window (owner decision 2026-11-28).
  const windowState = useAttendanceWindow(sessionDetails);
  const isLocked = windowState !== 'OPEN';
  const lockedNotice = sessionDetails ? windowNotice(windowState, sessionDetails, locale) : null;

  // Online / Offline Detection
  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Auth gate
  useAccessGuard(PAGE_ACCESS, {
    onForbidden: () =>
      toast.error(
        isRtl
          ? 'صلاحيات دورك لا تشمل تسجيل الحضور.'
          : 'Your role does not include recording attendance.',
      ),
  });

  // Load Sessions
  useEffect(() => {
    async function loadTodaySessions() {
      if (!user || !activeTenant) return;
      setIsLoadingSessions(true);
      try {
        const todayStr = localDateString();
        const res = await api.attendance.listSessions(
          { dateFrom: todayStr, dateTo: todayStr },
          { fresh: true },
        );
        // A finished quick attendance (several groups in one session) has its own page; nothing to mark in it here.
        const sessionList = (res?.items || []).filter((s) => (s.sections?.length ?? 1) === 1);
        setSessions(sessionList);
        if (!selectedSessionId && sessionList.length > 0 && sessionList[0]) {
          setSelectedSessionId(sessionList[0].id);
        }
      } catch (err) {
        console.error('Failed to load sessions for quick attendance:', err);
      } finally {
        setIsLoadingSessions(false);
      }
    }
    loadTodaySessions();
  }, [user, activeTenant, selectedSessionId]);

  // Load Session Details Roster
  const loadRoster = useCallback(
    async (sid: string) => {
      if (!sid) return;
      setIsLoadingRoster(true);
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          // Try offline store
          const cached = await offlineStore.getCachedSession(sid);
          if (cached) {
            setSessionDetails(cached);
            setIsLoadingRoster(false);
            return;
          }
        }
        const data = await api.attendance.getSession(sid);
        setSessionDetails(data);
        // Cache for offline resilience
        await offlineStore.cacheSessionRoster(data);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : locale === 'ar'
              ? 'تعذر تحميل كشف الحضور'
              : 'Failed to load attendance roster';
        toast.error(msg);
      } finally {
        setIsLoadingRoster(false);
      }
    },
    [toast, locale],
  );

  // Marks saved while offline are sent as soon as the connection returns (and when the page opens online).
  const syncOfflineMarks = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const { synced, failed, rejected } = await offlineStore.syncPendingMarks();
    if (rejected > 0) {
      toast.error(
        locale === 'ar'
          ? `${rejected} من التسجيلات المحفوظة على الجهاز اترفضت: وصلت بعد ما الحصة خلصت بأكتر من 6 ساعات أو الحصة اتقفلت.`
          : `${rejected} offline marks were refused: they arrived more than 6 hours after the session or it was closed.`,
      );
    }
    if (synced > 0) {
      toast.success(
        locale === 'ar'
          ? `تمت مزامنة ${synced} من تسجيلات الحضور المحفوظة محلياً`
          : `${synced} attendance marks saved offline were synced`,
      );
      if (selectedSessionId) void loadRoster(selectedSessionId);
    }
    if (failed > 0) {
      toast.error(
        locale === 'ar'
          ? `تعذرت مزامنة ${failed} من التسجيلات المحفوظة محلياً، وستتم إعادة المحاولة`
          : `${failed} offline attendance marks could not be synced; they will be retried`,
      );
    }
  }, [loadRoster, locale, selectedSessionId, toast]);

  useEffect(() => {
    if (isOnline) void syncOfflineMarks();
  }, [isOnline, syncOfflineMarks]);

  useEffect(() => {
    if (selectedSessionId) {
      loadRoster(selectedSessionId);
    }
  }, [selectedSessionId, loadRoster]);

  // Fast One-Tap Status Toggle
  const handleRecordStatus = async (
    playerId: string,
    status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED',
  ) => {
    if (!selectedSessionId || pendingPlayerIds.has(playerId)) return;

    setPendingPlayerIds((prev) => new Set(prev).add(playerId));

    // Optimistic UI update
    setSessionDetails((prev) => {
      if (!prev) return null;
      const updatedRoster = (prev.roster || []).map((item) =>
        item.playerId === playerId ? { ...item, status } : item,
      );
      // recalculate counts
      let pCount = 0,
        lCount = 0,
        aCount = 0,
        eCount = 0,
        uCount = 0;
      updatedRoster.forEach((r) => {
        if (r.status === 'PRESENT') pCount++;
        else if (r.status === 'LATE') lCount++;
        else if (r.status === 'ABSENT') aCount++;
        else if (r.status === 'EXCUSED') eCount++;
        else uCount++;
      });
      return {
        ...prev,
        roster: updatedRoster,
        totalPresent: pCount,
        totalLate: lCount,
        totalAbsent: aCount,
        totalExcused: eCount,
        totalUnmarked: uCount,
      };
    });

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // Saved on the device and sent through the same endpoint when the connection returns (see syncOfflineMarks)
        await offlineStore.enqueueMark({ sessionId: selectedSessionId, playerId, status });
        toast.info(
          locale === 'ar' ? 'تم الحفظ محلياً (وضع غير متصل)' : 'Saved locally (offline mode)',
        );
      } else {
        await api.attendance.recordAttendance({
          sessionId: selectedSessionId,
          playerId,
          status,
          idempotencyKey: crypto.randomUUID(),
        });
      }
    } catch (err: unknown) {
      const msg =
        attendanceWindowErrorMessage(err, locale) ??
        (err instanceof Error
          ? err.message
          : locale === 'ar'
            ? 'فشل تسجيل الحضور'
            : 'Failed to record attendance');
      toast.error(msg);
      // Rollback roster
      loadRoster(selectedSessionId);
    } finally {
      setPendingPlayerIds((prev) => {
        const next = new Set(prev);
        next.delete(playerId);
        return next;
      });
    }
  };

  // Bulk Action: Mark All Present
  const handleMarkAllPresent = async () => {
    if (!selectedSessionId || !sessionDetails?.roster) return;
    setIsBulkMarking(true);

    const unmarkedOrAbsent = sessionDetails.roster.filter((r) => r.status !== 'PRESENT');

    if (unmarkedOrAbsent.length === 0) {
      toast.info(
        locale === 'ar'
          ? 'جميع اللاعبين مسجلين حضور بالفعل'
          : 'All players are already marked as present',
      );
      setIsBulkMarking(false);
      return;
    }

    try {
      await api.attendance.bulkRecordAttendance({
        sessionId: selectedSessionId,
        idempotencyKey: crypto.randomUUID(),
        records: unmarkedOrAbsent.map((r) => ({
          playerId: r.playerId,
          status: 'PRESENT' as const,
        })),
      });
      toast.success(
        locale === 'ar'
          ? `تم تحضير ${unmarkedOrAbsent.length} لاعب بنجاح`
          : `${unmarkedOrAbsent.length} players marked as present`,
      );
      loadRoster(selectedSessionId);
    } catch (err: unknown) {
      const msg =
        attendanceWindowErrorMessage(err, locale) ??
        (err instanceof Error
          ? err.message
          : locale === 'ar'
            ? 'فشل التحضير الجماعي'
            : 'Bulk attendance marking failed');
      toast.error(msg);
    } finally {
      setIsBulkMarking(false);
    }
  };

  const filteredRoster = (sessionDetails?.roster || []).filter((item) => {
    const rawName = typeof item?.playerName === 'string' ? item.playerName : '';
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query || rawName.toLowerCase().includes(query);
    const matchesStatus = statusFilter === 'ALL' || item?.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title={locale === 'ar' ? 'التحضير السريع (Quick Attendance)' : 'Quick Attendance'}
          description={
            locale === 'ar'
              ? 'تسجيل فوري لحضور اللاعبين بنقرة واحدة، ودعم كامل للعمل دون اتصال بالإنترنت.'
              : 'Instant one-tap player attendance recording with full offline support.'
          }
          actions={
            <div className="flex items-center gap-2.5">
              {!isOnline && (
                <span className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-600 border border-amber-500/20">
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>
                    {locale === 'ar' ? 'أوفلاين (يتم الحفظ محلياً)' : 'Offline (saving locally)'}
                  </span>
                </span>
              )}
              {selectedSessionId && !isLocked && (
                <Link
                  href="/attendance/branch?scan=1"
                  className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 transition-all cursor-pointer"
                >
                  <QrCode className="h-4 w-4" />
                  <span>{locale === 'ar' ? 'مسح QR' : 'Scan QR'}</span>
                </Link>
              )}
              {selectedSessionId && (
                <Link
                  href={`/attendance/sessions/${selectedSessionId}`}
                  className="flex items-center gap-2 rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-(--text-main) hover:border-[var(--accent-primary)] transition-all cursor-pointer"
                >
                  <span>{locale === 'ar' ? 'الكشف الكامل والمالية' : 'Full Roster & Finance'}</span>
                  <ArrowIcon className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          }
        />

        {/* Session Selector Strip */}
        <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Zap className="h-5 w-5 text-emerald-500" />
              <label htmlFor="session-select" className="text-sm font-bold text-(--text-main)">
                {locale === 'ar' ? 'اختر الحصة التدريبية:' : 'Select Training Session:'}
              </label>
            </div>

            <div className="flex items-center gap-3">
              <select
                id="session-select"
                value={selectedSessionId}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2 text-xs font-semibold text-(--text-main) focus:outline-none focus:ring-2 focus:ring-(--accent-primary)"
              >
                {isLoadingSessions ? (
                  <option>{locale === 'ar' ? 'جارٍ تحميل الحصص...' : 'Loading sessions...'}</option>
                ) : sessions.length === 0 ? (
                  <option>
                    {locale === 'ar' ? 'لا توجد حصص مجدولة اليوم' : 'No sessions scheduled today'}
                  </option>
                ) : (
                  sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.groupName} - {s.branchName} ({s.startTime} - {s.endTime})
                    </option>
                  ))
                )}
              </select>

              <button
                type="button"
                onClick={() => selectedSessionId && loadRoster(selectedSessionId)}
                className="p-2 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-muted) hover:text-(--text-main) hover:border-[var(--accent-primary)] transition-all cursor-pointer"
                title={locale === 'ar' ? 'تحديث الكشف' : 'Refresh Roster'}
              >
                <RefreshCw className={`h-4 w-4 ${isLoadingRoster ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* KPI Counters Strip */}
          {sessionDetails && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-(--border-subtle)">
              <div className="rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-3 text-center">
                <span className="text-[11px] text-(--text-muted) block mb-0.5">
                  {locale === 'ar' ? 'الإجمالي' : 'Total'}
                </span>
                <span className="text-lg font-black text-(--text-main)">
                  {sessionDetails.roster?.length || 0}
                </span>
              </div>
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-center">
                <span className="text-[11px] text-emerald-600 font-bold block mb-0.5">
                  {locale === 'ar' ? 'حاضر' : 'Present'}
                </span>
                <span className="text-lg font-black text-emerald-600">
                  {sessionDetails.totalPresent}
                </span>
              </div>
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-center">
                <span className="text-[11px] text-amber-600 font-bold block mb-0.5">
                  {locale === 'ar' ? 'متأخر' : 'Late'}
                </span>
                <span className="text-lg font-black text-amber-600">
                  {sessionDetails.totalLate}
                </span>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-center">
                <span className="text-[11px] text-rose-600 font-bold block mb-0.5">
                  {locale === 'ar' ? 'غائب' : 'Absent'}
                </span>
                <span className="text-lg font-black text-rose-600">
                  {sessionDetails.totalAbsent}
                </span>
              </div>
              <div className="rounded-xl border border-slate-500/20 bg-slate-500/5 p-3 text-center">
                <span className="text-[11px] text-slate-500 font-bold block mb-0.5">
                  {locale === 'ar' ? 'غير محدد' : 'Unmarked'}
                </span>
                <span className="text-lg font-black text-slate-600 dark:text-slate-300">
                  {sessionDetails.totalUnmarked}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Toolbar: Search, Filter, Bulk Mark */}
        {sessionDetails && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="absolute right-3 rtl:right-3 ltr:left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-(--text-muted) pointer-events-none" />
                <input
                  type="text"
                  placeholder={locale === 'ar' ? 'بحث باسم اللاعب...' : 'Search by player name...'}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] py-2 pr-9 rtl:pr-9 ltr:pl-9 pl-3 text-xs text-(--text-main) placeholder-(--text-muted) focus:outline-none focus:ring-2 focus:ring-(--accent-primary)"
                />
              </div>

              {/* Status Filter Pills */}
              <div className="flex items-center gap-1 overflow-x-auto p-1 rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)]">
                {(['ALL', 'UNMARKED', 'PRESENT', 'LATE', 'ABSENT'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                      statusFilter === st
                        ? 'bg-(--accent-primary) text-(--accent-primary-fg) shadow-sm'
                        : 'text-(--text-muted) hover:text-(--text-main)'
                    }`}
                  >
                    {st === 'ALL'
                      ? locale === 'ar'
                        ? 'الكل'
                        : 'All'
                      : st === 'UNMARKED'
                        ? locale === 'ar'
                          ? 'غير محدد'
                          : 'Unmarked'
                        : st === 'PRESENT'
                          ? locale === 'ar'
                            ? 'حاضر'
                            : 'Present'
                          : st === 'LATE'
                            ? locale === 'ar'
                              ? 'متأخر'
                              : 'Late'
                            : locale === 'ar'
                              ? 'غائب'
                              : 'Absent'}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Bulk Action */}
            <button
              type="button"
              id="btn-mark-all-present"
              onClick={handleMarkAllPresent}
              disabled={isBulkMarking || isLocked}
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 transition-all cursor-pointer w-full sm:w-auto justify-center"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {isBulkMarking
                  ? locale === 'ar'
                    ? 'جارٍ التحضير...'
                    : 'Marking...'
                  : locale === 'ar'
                    ? 'تحضير الكل كحاضر (1-Tap)'
                    : 'Mark All Present (1-Tap)'}
              </span>
            </button>
          </div>
        )}

        {lockedNotice && (
          <div
            role="status"
            className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-700 dark:text-amber-300"
          >
            {lockedNotice}
          </div>
        )}

        {/* Rapid Roster Grid */}
        {isLoadingRoster ? (
          <AttendanceListSkeleton rows={8} />
        ) : !sessionDetails ? (
          <div className="py-20 text-center text-xs text-(--text-muted)">
            {locale === 'ar'
              ? 'يرجى اختيار حصة تدريبية لعرض الكشف.'
              : 'Please select a training session to view the roster.'}
          </div>
        ) : filteredRoster.length === 0 ? (
          <div className="py-16 text-center text-xs text-(--text-muted) rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)]">
            {locale === 'ar'
              ? 'لا يوجد لاعبين مطابقين للبحث أو الفلتر.'
              : 'No players match your search or filter.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredRoster.map((player) => {
              const isPending = pendingPlayerIds.has(player.playerId);
              const isClosed = isLocked;

              return (
                <div
                  key={player.playerId}
                  className={`rounded-2xl border p-4 space-y-3 transition-all ${
                    player.status === 'PRESENT'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : player.status === 'LATE'
                        ? 'border-amber-500/30 bg-amber-500/5'
                        : player.status === 'ABSENT'
                          ? 'border-rose-500/30 bg-rose-500/5'
                          : player.status === 'EXCUSED'
                            ? 'border-sky-500/30 bg-sky-500/5'
                            : 'border-(--border-subtle) bg-[var(--bg-surface)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-(--text-main)">{player.playerName}</h4>
                      {player.jerseyNumber && (
                        <span className="text-[11px] text-(--text-muted)">
                          {locale === 'ar' ? 'رقم: #' : 'No. #'}
                          {player.jerseyNumber}
                        </span>
                      )}
                    </div>

                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                        player.status === 'PRESENT'
                          ? 'bg-emerald-500/20 text-emerald-600 border-emerald-500/30'
                          : player.status === 'LATE'
                            ? 'bg-amber-500/20 text-amber-600 border-amber-500/30'
                            : player.status === 'ABSENT'
                              ? 'bg-rose-500/20 text-rose-600 border-rose-500/30'
                              : player.status === 'EXCUSED'
                                ? 'bg-sky-500/20 text-sky-600 border-sky-500/30'
                                : 'bg-slate-500/20 text-slate-500 border-slate-500/30'
                      }`}
                    >
                      {player.status === 'PRESENT'
                        ? locale === 'ar'
                          ? 'حاضر'
                          : 'Present'
                        : player.status === 'LATE'
                          ? locale === 'ar'
                            ? 'متأخر'
                            : 'Late'
                          : player.status === 'ABSENT'
                            ? locale === 'ar'
                              ? 'غائب'
                              : 'Absent'
                            : player.status === 'EXCUSED'
                              ? locale === 'ar'
                                ? 'معذور'
                                : 'Excused'
                              : locale === 'ar'
                                ? 'غير محدد'
                                : 'Unmarked'}
                    </span>
                  </div>

                  {/* 4 Large 1-Tap Toggle Buttons */}
                  <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-(--border-subtle)">
                    <button
                      type="button"
                      disabled={isPending || isClosed}
                      onClick={() => handleRecordStatus(player.playerId, 'PRESENT')}
                      className={`flex flex-col items-center justify-center py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        player.status === 'PRESENT'
                          ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500'
                          : 'bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20'
                      } disabled:opacity-50`}
                    >
                      <Check className="h-4 w-4 mb-0.5" />
                      <span className="text-[10px]">{locale === 'ar' ? 'حاضر' : 'Present'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isPending || isClosed}
                      onClick={() => handleRecordStatus(player.playerId, 'LATE')}
                      className={`flex flex-col items-center justify-center py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        player.status === 'LATE'
                          ? 'bg-amber-600 text-white shadow-sm ring-2 ring-amber-500'
                          : 'bg-amber-500/10 text-amber-600 hover:bg-amber-500/20'
                      } disabled:opacity-50`}
                    >
                      <Clock4 className="h-4 w-4 mb-0.5" />
                      <span className="text-[10px]">{locale === 'ar' ? 'متأخر' : 'Late'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isPending || isClosed}
                      onClick={() => handleRecordStatus(player.playerId, 'ABSENT')}
                      className={`flex flex-col items-center justify-center py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        player.status === 'ABSENT'
                          ? 'bg-rose-600 text-white shadow-sm ring-2 ring-rose-500'
                          : 'bg-rose-500/10 text-rose-600 hover:bg-rose-500/20'
                      } disabled:opacity-50`}
                    >
                      <XCircle className="h-4 w-4 mb-0.5" />
                      <span className="text-[10px]">{locale === 'ar' ? 'غائب' : 'Absent'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isPending || isClosed}
                      onClick={() => handleRecordStatus(player.playerId, 'EXCUSED')}
                      className={`flex flex-col items-center justify-center py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        player.status === 'EXCUSED'
                          ? 'bg-sky-600 text-white shadow-sm ring-2 ring-sky-500'
                          : 'bg-sky-500/10 text-sky-600 hover:bg-sky-500/20'
                      } disabled:opacity-50`}
                    >
                      <HelpCircle className="h-4 w-4 mb-0.5" />
                      <span className="text-[10px]">{locale === 'ar' ? 'معذور' : 'Excused'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function QuickAttendancePage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-500 border-t-transparent" />
        </div>
      }
    >
      <QuickAttendanceContent />
    </React.Suspense>
  );
}
