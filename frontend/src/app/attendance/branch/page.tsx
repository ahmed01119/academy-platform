'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCheck,
  CheckCircle2,
  CirclePlus,
  Clock,
  Lock,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  Permission,
  type QuickAttendanceFinishResponse,
  type QuickAttendanceStatus,
  type QuickPlayerMoney,
  type QuickRosterResponse,
} from '@academy/shared';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import type { AccessRule } from '@/lib/auth/access-rules';
import { apiClient } from '@/api/client';
import { getErrorMessage } from '@/lib/http/api-error';
import { AppShell } from '@/components/layout/AppShell';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { EmptyState, ErrorState, Modal, PageHeader, useToast } from '@/components/ui';
import { PageSkeleton } from '@/components/ui/skeleton';
import { QuickNewPlayerModal } from '@/features/players/components/QuickNewPlayerModal';
import { SubscriptionFeeFields } from '@/features/attendance/components/SubscriptionFeeFields';
import { PlayerCharges } from '@/features/finance/components/PlayerCharges';
import { RecordExpenseModal } from '@/features/finance/components/RecordExpenseModal';
import { WaitingAttendance } from '@/features/attendance/components/WaitingAttendance';
import {
  addWaiting,
  isConnectionProblem,
  isToSend,
  loadRosterCopy,
  readWaiting,
  removeWaiting,
  saveRosterCopy,
  sendWaiting,
  WAITING_CHANGED,
  withWaiting,
  type WaitingSheet,
} from '@/features/attendance/offline-quick';
import { QuickPaymentRow } from '@/features/attendance/components/QuickPaymentRow';
import { QrCameraScanner } from '@/features/attendance/components/QrCameraScanner';
import {
  AttendanceCorrectionDialog,
  type CorrectionTarget,
} from '@/features/attendance/components/AttendanceCorrectionDialog';
import {
  asNewSession,
  buildFinishPlan,
  clearDraft,
  draftKey,
  EMPTY_DRAFT,
  defaultFee,
  EMPTY_FEE,
  EMPTY_PAYMENT,
  groupForPlayer,
  groupOptionsFor,
  loadDraft,
  matchesSearch,
  mergeDraft,
  newSessionDraft,
  pendingPayments,
  previewFinish,
  payableBy,
  readFee,
  saveAttempt,
  saveDraft,
  type FeeChoice,
  type PaymentEntry,
  type PaymentMethod,
  type QuickDraft,
  type SaveAttempt,
} from '@/features/attendance/quick-roster';

const PAGE_ACCESS: AccessRule = { anyOf: [Permission.ATTENDANCE_MARK] };
const NO_GROUP = '__none__';

const STATUS_BUTTONS: Array<{
  status: QuickAttendanceStatus;
  ar: string;
  en: string;
  icon: React.ElementType;
  on: string;
}> = [
  {
    status: 'PRESENT',
    ar: 'حاضر',
    en: 'Present',
    icon: CheckCircle2,
    on: 'bg-emerald-600 text-white border-emerald-600',
  },
  {
    status: 'LATE',
    ar: 'متأخر',
    en: 'Late',
    icon: Clock,
    on: 'bg-amber-500 text-white border-amber-500',
  },
  {
    status: 'ABSENT',
    ar: 'غائب',
    en: 'Absent',
    icon: XCircle,
    on: 'bg-rose-600 text-white border-rose-600',
  },
  {
    status: 'EXCUSED',
    ar: 'معذور',
    en: 'Excused',
    icon: ShieldCheck,
    on: 'bg-sky-600 text-white border-sky-600',
  },
];

/**
 * Academy-wide quick attendance (owner decisions 2026-12-28): every player of every branch on one list, for everyone
 * who takes attendance, marked in a tap,
 * new players registered on the spot; "finish" saves one session with a section per group (2026-12-29) and records a
 * group's unmarked members absent. Another session can then be started on the same page (2026-12-30). The owner and the
 * admins may also type what a player pays, never required; finishing records what is still typed. Marks stay on the device until then, so leaving to the player form and
 * coming back keeps them, and the list reloads when the screen is shown again. Without a connection (2026-12-31) the
 * last list on the device is used, and a finished attendance waits on it until it can be sent.
 */
export default function QuickBranchAttendancePage() {
  const { user, activeTenant, isLoading } = useAuth();
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { toast } = useToast();
  const confirm = useConfirm();
  const { label: currencyLabel } = useAcademyCurrency();
  useAccessGuard(PAGE_ACCESS, {
    onForbidden: () =>
      toast.error(
        isAr
          ? 'صلاحيات دورك لا تشمل تسجيل الحضور.'
          : 'Your role does not include recording attendance.',
      ),
  });

  /** The roster as the API sent it; `roster` below is how the session being taken sees it. */
  const [loaded, setRoster] = useState<QuickRosterResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<QuickDraft>({ marks: {}, groups: {} });
  const isNewSession = Boolean(draft.newSession);
  const roster = useMemo(
    () => (loaded && isNewSession ? asNewSession(loaded) : loaded),
    [loaded, isNewSession],
  );
  /** playerId → the amount being typed for him (not recorded until saved or finished). */
  const [payments, setPayments] = useState<Record<string, PaymentEntry>>({});
  const [savingPayments, setSavingPayments] = useState<ReadonlySet<string>>(new Set());
  // Kept while the same payment is retried, so a lost answer never records it twice.
  const paymentAttempts = useRef(new Map<string, SaveAttempt>());
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('');
  const [branchFilter, setBranchFilter] = useState<string>('');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newPlayerFee, setNewPlayerFee] = useState<FeeChoice>(EMPTY_FEE);
  const [isNewPlayerFeeOpen, setIsNewPlayerFeeOpen] = useState(false);
  // QR merged into quick attendance (owner decision 2026-12-28): ?scan=1 opens the camera (the old scanner link).
  // The camera is open from the start; tapping marks by hand at the same time (owner decision 2026-12-28).
  const [isScanOpen, setIsScanOpen] = useState(true);
  const [lastScan, setLastScan] = useState<{ name: string; status: string; ok: boolean } | null>(
    null,
  );
  const [requesting, setRequesting] = useState<CorrectionTarget | null>(null);
  const [isExpenseOpen, setIsExpenseOpen] = useState(false);
  /** The player whose expenses are open. */
  const [chargesOf, setChargesOf] = useState<{ id: string; name: string } | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [result, setResult] = useState<QuickAttendanceFinishResponse | null>(null);

  // The old QR scanner link lands here with ?scan=1: open the camera straight away.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('scan') === '1') {
      setIsScanOpen(true);
      // Drop the parameter: the old scanner link has done its job.
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const tenantId = activeTenant?.tenantId ?? '';
  const userId = user?.id ?? '';
  const owner = useMemo(() => ({ tenantId, userId }), [tenantId, userId]);
  /** The last request did not reach the platform: the list is the one on the device. */
  const [isOffline, setIsOffline] = useState(false);
  /** When the list on the device was last updated, while it is the one on screen. */
  const [copyFrom, setCopyFrom] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<WaitingSheet[]>([]);
  const [isSending, setIsSending] = useState(false);
  const isLoadingList = useRef(false);
  const hasList = useRef(false);
  const storageKey = roster ? draftKey(tenantId, roster.date) : null;

  const load = useCallback(
    async (opts: { keepDraft?: boolean } = {}) => {
      const show = (list: QuickRosterResponse) => {
        const res = withWaiting(list, readWaiting(owner));
        hasList.current = true;
        setRoster(res);
        setLoadError(null);
        const key = draftKey(tenantId, res.date);
        setDraft((prev) => {
          const saved = opts.keepDraft ? prev : loadDraft(key);
          return mergeDraft((saved?.newSession ? asNewSession(res) : res).players, saved);
        });
      };
      isLoadingList.current = true;
      try {
        // What waits goes first, so the list that comes back already counts it.
        if (readWaiting(owner).some(isToSend)) await sendWaiting(owner);
        const res = await apiClient.attendance.quickRoster();
        saveRosterCopy(owner, res);
        setIsOffline(false);
        setCopyFrom(null);
        show(res);
        // The page itself is kept too, so it opens without a connection.
        navigator.serviceWorker?.controller?.postMessage({ type: 'KEEP_OFFLINE_PAGE' });
      } catch (err) {
        if (isConnectionProblem(err)) {
          setIsOffline(true);
          // The list on screen is at least as new as the copy.
          if (hasList.current) return;
          const copy = loadRosterCopy(owner);
          if (copy) {
            setCopyFrom(copy.savedAt);
            show(copy.roster);
            return;
          }
        }
        setLoadError(
          getErrorMessage(
            err,
            isAr
              ? 'مفيش نت، ومفيش قايمة محفوظة على الجهاز لسه. افتح الصفحة مرة والنت شغال.'
              : 'You are offline and no list is kept on this device yet. Open this page once while online.',
          ),
        );
      } finally {
        isLoadingList.current = false;
      }
    },
    [tenantId, owner, isAr],
  );

  useEffect(() => {
    if (user && activeTenant) void load();
  }, [user, activeTenant, load]);

  // What waits on the device changes here, and wherever in the app it is sent from.
  useEffect(() => {
    let toSend = readWaiting(owner).filter(isToSend).length;
    const refresh = () => {
      const list = readWaiting(owner);
      const left = list.filter(isToSend).length;
      setWaiting(list);
      if (left < toSend && !isLoadingList.current) void load({ keepDraft: true });
      toSend = left;
    };
    refresh();
    const onOffline = () => setIsOffline(true);
    const onOnline = () => void load({ keepDraft: true });
    window.addEventListener(WAITING_CHANGED, refresh);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener(WAITING_CHANGED, refresh);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [owner, load]);

  // The platform may come back without the device noticing (its own connection never dropped).
  useEffect(() => {
    if (!isOffline) return;
    const timer = window.setInterval(() => {
      if (navigator.onLine && !isLoadingList.current) void load({ keepDraft: true });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isOffline, load]);

  // A player registered from the full form (another page or tab) shows up when the coach comes back.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void load({ keepDraft: true });
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  useEffect(() => {
    if (storageKey) saveDraft(storageKey, draft);
  }, [storageKey, draft]);

  const groups = useMemo(() => roster?.groups ?? [], [roster]);
  const players = useMemo(() => roster?.players ?? [], [roster]);
  const branches = useMemo(() => roster?.branches ?? [], [roster]);
  const manyBranches = branches.length > 1;
  const branchName = useCallback(
    (id: string) => branches.find((b) => b.id === id)?.name ?? '',
    [branches],
  );
  /** A group's name, with its branch when the academy has several. */
  const groupLabel = useCallback(
    (id: string) => {
      const g = groups.find((x) => x.id === id);
      if (!g) return '';
      return manyBranches ? `${g.name} · ${branchName(g.branchId)}` : g.name;
    },
    [groups, manyBranches, branchName],
  );
  const groupName = groupLabel;
  // The group chips follow the branch filter.
  const shownGroups = useMemo(
    () => (branchFilter ? groups.filter((g) => g.branchId === branchFilter) : groups),
    [groups, branchFilter],
  );

  const visible = useMemo(
    () =>
      players.filter(
        (p) =>
          matchesSearch(p.name, search) &&
          (!branchFilter || p.branchIds.includes(branchFilter)) &&
          (!groupFilter ||
            (groupFilter === NO_GROUP
              ? p.groupIds.length === 0
              : p.groupIds.includes(groupFilter))),
      ),
    [players, search, groupFilter, branchFilter],
  );

  const plan = useMemo(() => buildFinishPlan(players, groups, draft), [players, groups, draft]);
  const markedCount = Object.keys(draft.marks).filter((id) =>
    players.some((p) => p.id === id),
  ).length;

  const mark = (playerId: string, status: QuickAttendanceStatus) =>
    setDraft((prev) => {
      const marks = { ...prev.marks };
      if (marks[playerId] === status) delete marks[playerId];
      else marks[playerId] = status;
      return { ...prev, marks };
    });

  const chooseGroup = (playerId: string, groupId: string) =>
    setDraft((prev) => ({ ...prev, groups: { ...prev.groups, [playerId]: groupId } }));

  const markAllVisiblePresent = () =>
    setDraft((prev) => {
      const marks = { ...prev.marks };
      for (const p of visible) if (!marks[p.id]) marks[p.id] = 'PRESENT';
      return { ...prev, marks };
    });

  const updateMoney = (playerId: string, money: QuickPlayerMoney) =>
    setRoster((prev) =>
      prev
        ? { ...prev, players: prev.players.map((x) => (x.id === playerId ? { ...x, money } : x)) }
        : prev,
    );

  /** Gives a player his subscription. Returns false (with a message shown) when it was not saved. */
  const setSubscription = async (
    playerId: string,
    fee: NonNullable<ReturnType<typeof readFee>>,
  ): Promise<boolean> => {
    try {
      const res = await apiClient.attendance.quickSubscription({ playerId, ...fee });
      updateMoney(playerId, res.money);
      toast.success(
        isAr
          ? `الاشتراك اتحفظ، ومحسوب من ${res.startDate}`
          : `Subscription saved, counted from ${res.startDate}`,
      );
      return true;
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر حفظ الاشتراك' : 'Could not save the subscription'),
      );
      return false;
    }
  };

  const addPlayer = async (
    values: Parameters<React.ComponentProps<typeof QuickNewPlayerModal>['onSubmit']>[0],
    groupId: string,
  ) => {
    if (!roster) return;
    const fee = readFee(newPlayerFee);
    if (!fee && newPlayerFee.text.trim() !== '') {
      throw new Error(
        isAr
          ? 'قيمة الاشتراك مش مكتوبة صح: صلّحها أو امسحها'
          : 'The subscription fee is not a valid amount: fix or clear it',
      );
    }
    try {
      const created = await apiClient.attendance.quickAddPlayer({
        groupId,
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        gender: values.gender,
        birthYear: values.birthYear.trim() ? parseInt(values.birthYear.trim(), 10) : null,
        jerseyNumber: values.jerseyNumber.trim() ? parseInt(values.jerseyNumber.trim(), 10) : null,
        guardianName: values.guardianName.trim(),
        guardianPhone: values.guardianPhone.trim(),
      });
      setRoster((prev) =>
        prev
          ? {
              ...prev,
              players: [...prev.players, created].sort((a, b) => a.name.localeCompare(b.name)),
            }
          : prev,
      );
      setDraft((prev) => ({
        ...prev,
        marks: { ...prev.marks, [created.id]: 'PRESENT' },
        groups: { ...prev.groups, [created.id]: groupId },
      }));
      setIsAddOpen(false);
      toast.success(
        isAr ? `اتسجل ${created.name} واتحضر` : `${created.name} registered and marked present`,
      );
      // The player is saved whatever happens here. The unified subscription starts by itself with his first session.
      if (fee && !('unified' in fee)) await setSubscription(created.id, fee);
    } catch (err) {
      throw new Error(
        getErrorMessage(err, isAr ? 'تعذر تسجيل اللاعب' : 'Could not register the player'),
      );
    }
  };

  // A scanned card marks the player on the list (saved with the rest on finish).
  const onScan = async (code: string) => {
    try {
      const res = await apiClient.attendance.quickScan(code);
      const player = players.find((x) => x.id === res.playerId);
      if (!player) {
        // Registered after the list was loaded: reload, keeping the marks.
        await load({ keepDraft: true });
      }
      if (player?.today?.locked) {
        setLastScan({
          name: isAr
            ? `${res.name}: حصته اتقفلت، ابعت طلب تعديل`
            : `${res.name}: his session is closed, send a change request`,
          status: '',
          ok: false,
        });
        return;
      }
      setDraft((prev) => ({ ...prev, marks: { ...prev.marks, [res.playerId]: res.status } }));
      setLastScan({
        name: res.name,
        status:
          res.status === 'LATE'
            ? isAr
              ? `متأخر ${res.latenessMinutes} دقيقة`
              : `late ${res.latenessMinutes} min`
            : isAr
              ? 'حاضر'
              : 'present',
        ok: true,
      });
    } catch (err) {
      if (isConnectionProblem(err)) setIsOffline(true);
      setLastScan({
        name: isConnectionProblem(err)
          ? isAr
            ? 'مسح الكروت محتاج نت: حضّر من القايمة'
            : 'Scanning needs a connection: mark on the list'
          : getErrorMessage(err, isAr ? 'كارت مش معروف' : 'Unknown card'),
        status: '',
        ok: false,
      });
    }
  };

  const owedBy = (playerId: string) =>
    payableBy(players.find((p) => p.id === playerId)?.money, roster?.unifiedFee);

  /** Where a payment goes and its key, which a retry of the same payment keeps. */
  const paymentTarget = (playerId: string, amount: number, method: PaymentMethod) => {
    const player = players.find((p) => p.id === playerId);
    const groupId = player ? groupForPlayer(player, groups, draft) : null;
    const branchId = groups.find((g) => g.id === groupId)?.branchId;
    // Paid after his session was finished: counted in that session. Otherwise it joins the session on finish.
    const sessionId = player?.today?.locked ? player.today.sessionId || undefined : undefined;
    const attempt = saveAttempt(
      paymentAttempts.current.get(playerId),
      JSON.stringify([amount, method, branchId]),
      () => crypto.randomUUID(),
    );
    paymentAttempts.current.set(playerId, attempt);
    return { branchId, sessionId, key: attempt.key };
  };

  /** Records one player's payment; throws when it was not recorded (the amount stays typed). */
  const recordPayment = async (playerId: string, amount: number, method: PaymentMethod) => {
    if (!players.some((p) => p.id === playerId)) return;
    const { branchId, sessionId, key } = paymentTarget(playerId, amount, method);
    setSavingPayments((prev) => new Set(prev).add(playerId));
    try {
      const res = await apiClient.attendance.quickPayment({
        playerId,
        amount,
        paymentMethod: method,
        branchId,
        sessionId,
        idempotencyKey: key,
      });
      paymentAttempts.current.delete(playerId);
      setPayments(({ [playerId]: _recorded, ...rest }) => rest);
      updateMoney(playerId, res.money);
    } finally {
      setSavingPayments((prev) => {
        const next = new Set(prev);
        next.delete(playerId);
        return next;
      });
    }
  };

  const saveTypedPayment = async (playerId: string) => {
    const typed = pendingPayments({ [playerId]: payments[playerId] ?? EMPTY_PAYMENT }, owedBy)
      .ready[0];
    const name = players.find((p) => p.id === playerId)?.name ?? '';
    if (!typed) return;
    try {
      await recordPayment(playerId, typed.amount, typed.method);
      toast.success(
        isAr
          ? `اتسجل ${typed.amount.toLocaleString()} ${currencyLabel} من ${name}`
          : `${typed.amount.toLocaleString()} ${currencyLabel} recorded from ${name}`,
      );
    } catch (err) {
      if (isConnectionProblem(err)) {
        setIsOffline(true);
        toast.error(
          isAr
            ? 'مفيش نت: سيب المبلغ مكتوب وهيتسجل مع إنهاء التحضير'
            : 'You are offline: leave the amount typed, it is recorded when you finish',
        );
        return;
      }
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر تسجيل المبلغ' : 'Could not record the payment'),
      );
      // Someone else may have recorded it: show what he owes now.
      void load({ keepDraft: true });
    }
  };

  /** Records every amount still typed, a few at a time. Returns those not recorded, and whether the connection failed. */
  const recordTypedPayments = async () => {
    const queue = [...pendingPayments(payments, owedBy).ready];
    const failed: typeof queue = [];
    let connectionLost = false;
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { playerId, amount, method } = next;
        try {
          await recordPayment(playerId, amount, method);
        } catch (err) {
          failed.push(next);
          connectionLost ||= isConnectionProblem(err);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return { failed, connectionLost };
  };

  const startNewSession = () => {
    setDraft((prev) => newSessionDraft(loaded?.players ?? [], prev));
    setResult(null);
    setLastScan(null);
    document.querySelector('[role="main"]')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelNewSession = async () => {
    if (
      markedCount > 0 &&
      !(await confirm({
        title: isAr ? 'إلغاء الحصة الجديدة؟' : 'Discard the new session?',
        message: isAr
          ? 'التحضير اللي عملته في الحصة الجديدة هيتمسح. الحصص اللي خلصت مش هتتأثر.'
          : 'The marks of the new session are lost. Finished sessions are not affected.',
        confirmText: isAr ? 'إلغاء الحصة الجديدة' : 'Discard',
        cancelText: isAr ? 'كمّل التحضير' : 'Keep going',
        isDestructive: true,
      }))
    )
      return;
    setDraft(mergeDraft(loaded?.players ?? [], null));
  };

  /** Keeps the finished attendance on the device, with the payments still to record; it is sent by itself later. */
  const finishOffline = (
    attempt: SaveAttempt,
    unrecorded: ReturnType<typeof pendingPayments>['ready'],
  ) => {
    if (!roster || !loaded) return;
    const sheet: WaitingSheet = {
      sheetId: attempt.key,
      date: roster.date,
      takenAt: new Date().toISOString(),
      ...(isNewSession ? { newSession: true } : {}),
      marks: plan.marks,
      payments: unrecorded.map((p) => ({ ...p, ...paymentTarget(p.playerId, p.amount, p.method) })),
    };
    setIsOffline(true);
    if (!addWaiting(owner, sheet)) {
      toast.error(
        isAr
          ? 'مفيش نت، والجهاز مش قادر يحفظ التحضير. سيب الصفحة مفتوحة وجرّب تاني.'
          : 'You are offline and this device cannot keep the attendance. Leave the page open and try again.',
      );
      return;
    }
    for (const p of unrecorded) paymentAttempts.current.delete(p.playerId);
    if (storageKey) clearDraft(storageKey);
    const seen = withWaiting(loaded, [sheet]);
    setRoster(seen);
    setPayments({});
    setDraft(mergeDraft(seen.players, null));
    setIsConfirmOpen(false);
    document.querySelector('[role="main"]')?.scrollTo({ top: 0, behavior: 'smooth' });
    toast.success(
      isAr
        ? 'مفيش نت: التحضير اتحفظ على الجهاز وهيتبعت لوحده'
        : 'You are offline: the attendance is kept on this device and sent by itself',
    );
  };

  const sendNow = async () => {
    setIsSending(true);
    await load({ keepDraft: true });
    setIsSending(false);
  };

  /** Puts a refused attendance back on the list, to fix it and finish it again. */
  const restoreWaiting = (sheet: WaitingSheet) => {
    setDraft((prev) =>
      mergeDraft(players, {
        ...prev,
        marks: {
          ...prev.marks,
          ...Object.fromEntries(sheet.marks.map((m) => [m.playerId, m.status])),
        },
        groups: {
          ...prev.groups,
          ...Object.fromEntries(sheet.marks.map((m) => [m.playerId, m.groupId])),
        },
        ...(sheet.newSession ? { newSession: true } : {}),
      }),
    );
    removeWaiting(owner, sheet.sheetId);
  };

  const discardWaiting = async (sheet: WaitingSheet) => {
    if (
      sheet.problem &&
      !(await confirm({
        title: isAr ? 'مسح التحضير ده؟' : 'Delete this attendance?',
        message: isAr
          ? 'ماتحفظش على المنصة، ولو مسحته من الجهاز مش هيرجع.'
          : 'It was not saved on the platform; once deleted here it cannot be recovered.',
        confirmText: isAr ? 'امسحه' : 'Delete',
        cancelText: isAr ? 'رجوع' : 'Back',
        isDestructive: true,
      }))
    )
      return;
    removeWaiting(owner, sheet.sheetId);
  };

  const finish = async () => {
    if (!roster) return;
    setFinishing(true);
    const attempt = saveAttempt(draft.finish, JSON.stringify([isNewSession, plan.marks]), () =>
      crypto.randomUUID(),
    );
    try {
      if (!navigator.onLine) {
        finishOffline(attempt, pendingPayments(payments, owedBy).ready);
        return;
      }
      // First the money: a payment that fails stops here, so no session is closed without what was collected in it.
      const { failed, connectionLost } = await recordTypedPayments();
      if (connectionLost) {
        finishOffline(attempt, failed);
        return;
      }
      if (failed.length > 0) {
        const names = failed.map((f) => players.find((p) => p.id === f.playerId)?.name ?? '');
        toast.error(
          isAr
            ? `الحصة لسه متحفظتش: تعذر تسجيل المبلغ من ${names.join('، ')}. جرّب تاني أو امسح المبلغ.`
            : `The session is not saved yet: could not record the payment from ${names.join(', ')}. Try again or clear the amount.`,
        );
        setIsConfirmOpen(false);
        void load({ keepDraft: true });
        return;
      }
      setDraft((prev) => ({ ...prev, finish: attempt }));
      const res = await apiClient.attendance.quickFinish({
        date: roster.date,
        marks: plan.marks,
        sheetId: attempt.key,
        ...(isNewSession ? { newSession: true } : {}),
      });
      if (storageKey) clearDraft(storageKey);
      setDraft(EMPTY_DRAFT);
      setResult(res);
      setIsConfirmOpen(false);
      // The per-group summary is at the top of the page: bring it into view.
      document.querySelector('[role="main"]')?.scrollTo({ top: 0, behavior: 'smooth' });
      toast.success(isAr ? 'اتحفظ التحضير في حصة واحدة' : 'Attendance saved in one session');
      void load({ keepDraft: false });
    } catch (err) {
      // Whether it was saved is not known: sending it again with the same key never saves it twice.
      if (isConnectionProblem(err)) {
        finishOffline(attempt, []);
        return;
      }
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر حفظ التحضير' : 'Could not save the attendance'),
      );
    } finally {
      setFinishing(false);
    }
  };

  if (isLoading || !user || (!roster && !loadError)) {
    return (
      <AppShell>
        <PageSkeleton variant="list" />
      </AppShell>
    );
  }

  if (!roster) {
    return (
      <AppShell>
        <ErrorState
          message={loadError ?? (isAr ? 'تعذر تحميل اللاعيبة' : 'Could not load the players')}
          onRetry={() => void load()}
        />
      </AppShell>
    );
  }

  const preview = previewFinish(players, groups, plan);
  const typedPayments = pendingPayments(payments, owedBy);
  const typedTotal = typedPayments.ready.reduce((n, p) => n + p.amount, 0);
  const canStartNewSession = !isNewSession && groups.some((g) => g.closedToday);
  const openSections = result?.sessions.filter((s) => s.canOpenSheet) ?? [];
  const resultHref =
    openSections.length === 0
      ? null
      : result!.sessions.length > 1
        ? `/attendance/sheets/${result!.sheetId}`
        : `/attendance/sessions/${openSections[0]!.sessionId}`;
  const defaultGroupForNew = groupFilter && groupFilter !== NO_GROUP ? groupFilter : undefined; // Never guessed: the user picks the player's group.
  // The new-player form lists every group with its branch (the player is enrolled in the chosen group's branch).
  const newPlayerGroups = shownGroups.map((g) => ({ id: g.id, name: groupLabel(g.id) }));

  return (
    <AppShell>
      <div className="space-y-5 pb-28">
        <PageHeader
          title={isAr ? 'الحضور السريع' : 'Quick attendance'}
          description={
            isAr
              ? 'كل لاعيبة الأكاديمية في كل الفروع في قايمة واحدة. لما تخلص، بتتحفظ حصة واحدة واللاعيبة جواها متقسمين حسب مجموعاتهم.'
              : 'Every player of every branch on one list. When you finish, one session is saved with the players split by group.'
          }
          icon={Zap}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canStartNewSession && !result && (
                <button
                  type="button"
                  id="btn-quick-new-session"
                  onClick={startNewSession}
                  className="inline-flex items-center gap-2 rounded-xl border border-(--accent-primary) px-4 py-2.5 text-xs font-bold text-(--accent-primary) cursor-pointer"
                >
                  <CirclePlus className="h-4 w-4" />
                  {isAr ? 'حصة جديدة' : 'New session'}
                </button>
              )}
              {/* Expenses (owner decisions 2026-12-31): a coach's waits for the owner's approval. */}
              {roster.expenses && roster.expenses !== 'NO' && (
                <button
                  type="button"
                  id="btn-quick-expense"
                  disabled={isOffline}
                  onClick={() => setIsExpenseOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-(--accent-primary) px-4 py-2.5 text-xs font-bold text-(--accent-primary) cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Receipt className="h-4 w-4" />
                  {isAr ? 'مصروف' : 'Expense'}
                </button>
              )}
              <button
                type="button"
                id="btn-quick-add-player"
                disabled={isOffline}
                onClick={() => {
                  setNewPlayerFee(defaultFee(roster.unifiedFee));
                  setIsNewPlayerFeeOpen(false);
                  setIsAddOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) px-4 py-2.5 text-xs font-bold text-(--accent-primary-fg) shadow-sm hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <UserPlus className="h-4 w-4" />
                {isAr ? 'لاعب جديد' : 'New player'}
              </button>
            </div>
          }
        />

        {isOffline && (
          <p
            role="status"
            data-testid="quick-offline"
            className="flex items-center gap-2 rounded-2xl border border-(--border-app) bg-(--bg-surface) p-3 text-xs font-semibold text-(--text-main)"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <span>
              {isAr
                ? 'مفيش نت. حضّر عادي وانهي، وهيتبعت لوحده. الكروت واللاعب الجديد والمصروفات محتاجين نت.'
                : 'You are offline. Mark and finish as usual, it is sent later. Cards, new players and expenses need a connection.'}
              {copyFrom && (
                <span className="block font-normal text-(--text-muted)">
                  {isAr ? 'القايمة من ' : 'List from '}
                  {new Date(copyFrom).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              )}
            </span>
          </p>
        )}

        <WaitingAttendance
          sheets={waiting}
          date={roster.date}
          nameOf={(id) => players.find((p) => p.id === id)?.name ?? '—'}
          isAr={isAr}
          currencyLabel={currencyLabel}
          isSending={isSending}
          onSend={() => void sendNow()}
          onRestore={restoreWaiting}
          onRemove={(sheet) => void discardWaiting(sheet)}
        />

        {isNewSession && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-(--accent-primary) bg-(--badge-bg) p-3 text-xs"
          >
            <span className="font-semibold text-(--text-main)">
              {isAr
                ? 'بتحضّر حصة جديدة. اللي خلص قبل كده النهارده محفوظ زي ما هو.'
                : 'Taking a new session. What was finished earlier today is saved as it is.'}
            </span>
            <button
              type="button"
              onClick={() => void cancelNewSession()}
              className="font-bold text-(--text-muted) hover:text-(--text-main) cursor-pointer"
            >
              {isAr ? 'إلغاء الحصة الجديدة' : 'Discard new session'}
            </button>
          </div>
        )}

        {result && (
          <section
            aria-labelledby="quick-result-title"
            className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3"
          >
            <h2
              id="quick-result-title"
              className="flex items-center gap-2 text-sm font-bold text-(--text-main)"
            >
              <CheckCheck className="h-5 w-5 text-emerald-600" />
              {isAr ? 'اتحفظ التحضير في حصة واحدة' : 'Attendance saved in one session'}
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {result.sessions.map((s) => (
                <li
                  key={s.sessionId}
                  className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-3 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-(--text-main) truncate">
                      {s.groupName}
                      {manyBranches && (
                        <span className="font-normal text-(--text-muted)"> · {s.branchName}</span>
                      )}
                    </div>
                    <div className="text-(--text-muted)">
                      <bdi>
                        {s.startTime} - {s.endTime}
                      </bdi>
                      {' · '}
                      {isAr
                        ? `${s.present} حاضر · ${s.late} متأخر · ${s.absent} غائب${s.excused ? ` · ${s.excused} معذور` : ''}`
                        : `${s.present} present · ${s.late} late · ${s.absent} absent${s.excused ? ` · ${s.excused} excused` : ''}`}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                id="btn-quick-next-session"
                onClick={startNewSession}
                className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-bold text-(--accent-primary-fg) hover:brightness-110 cursor-pointer"
              >
                <CirclePlus className="h-4 w-4" />
                {isAr ? 'ابدأ حصة جديدة' : 'Start a new session'}
              </button>
              {/* A coach sees only the groups of his own branch in the sheet. */}
              {resultHref && (
                <Link
                  href={resultHref}
                  id="link-quick-sheet"
                  className="rounded-lg border border-(--border-subtle) bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-(--accent-primary) hover:border-(--accent-primary)"
                >
                  {isAr ? 'افتح كشف الحصة' : 'Open the session sheet'}
                </Link>
              )}
              <button
                type="button"
                onClick={() => setResult(null)}
                className="text-xs font-semibold text-(--text-muted) hover:text-(--text-main)"
              >
                {isAr ? 'إخفاء' : 'Dismiss'}
              </button>
            </div>
          </section>
        )}

        {/* Card scanning, open from the start; each scan shows its result at once and marks the list below. */}
        <section
          aria-labelledby="quick-scan-title"
          className="rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-3 space-y-3 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="quick-scan-title"
              className="flex items-center gap-2 text-sm font-bold text-(--text-main)"
            >
              <QrCode className="h-4 w-4 text-(--accent-primary)" />
              {isAr ? 'مسح كروت اللاعيبة' : 'Scan player cards'}
            </h2>
            <button
              type="button"
              id="btn-quick-scan"
              aria-expanded={isScanOpen}
              onClick={() => setIsScanOpen((v) => !v)}
              className="rounded-lg border border-(--border-subtle) px-2.5 py-1 text-xs font-semibold text-(--text-main) hover:border-(--accent-primary)"
            >
              {isScanOpen
                ? isAr
                  ? 'قفل الكاميرا'
                  : 'Close camera'
                : isAr
                  ? 'افتح الكاميرا'
                  : 'Open camera'}
            </button>
          </div>
          {isScanOpen && !isOffline && (
            <div className="mx-auto w-full max-w-md">
              <QrCameraScanner locale={locale} onCode={(code) => void onScan(code)} />
            </div>
          )}
          {lastScan && (
            <p
              role="status"
              className={`rounded-xl px-3 py-2 text-sm font-bold ${
                lastScan.ok
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 text-rose-600'
              }`}
            >
              {lastScan.ok ? `${lastScan.name}: ${lastScan.status}` : lastScan.name}
            </p>
          )}
        </section>

        {/* Filters */}
        <div className="rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-3 space-y-3 shadow-sm">
          <div className="flex flex-col sm:flex-row gap-2">
            <label className="relative flex-1">
              <span className="sr-only">{isAr ? 'دور على لاعب' : 'Search players'}</span>
              <Search className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3 h-4 w-4 text-(--text-muted)" />
              <input
                id="quick-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isAr ? 'دور على لاعب بالاسم' : 'Search by name'}
                className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) ps-9 pe-3 py-2.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)"
              />
            </label>
            {manyBranches && (
              <select
                id="quick-branch-filter"
                aria-label={isAr ? 'الفرع' : 'Branch'}
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setGroupFilter('');
                }}
                className="rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-2.5 text-sm text-(--text-main) outline-none"
              >
                <option value="">{isAr ? 'كل الفروع' : 'All branches'}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div
            className="flex gap-2 overflow-x-auto pb-1"
            role="group"
            aria-label={isAr ? 'المجموعات' : 'Groups'}
          >
            {[
              { id: '', name: isAr ? 'الكل' : 'All', trainsToday: false },
              ...shownGroups.map((g) => ({ ...g, name: groupLabel(g.id) })),
              { id: NO_GROUP, name: isAr ? 'بدون مجموعة' : 'No group', trainsToday: false },
            ].map((g) => (
              <button
                key={g.id || 'all'}
                type="button"
                aria-pressed={groupFilter === g.id}
                onClick={() => setGroupFilter(g.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  groupFilter === g.id
                    ? 'border-(--accent-primary) bg-(--accent-primary) text-(--accent-primary-fg)'
                    : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-main) hover:border-(--accent-primary)'
                }`}
              >
                {g.trainsToday && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                    title={isAr ? 'عندها حصة النهارده' : 'Trains today'}
                  />
                )}
                {g.name}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-(--text-muted)">
            <span>
              {isAr ? `${visible.length} لاعب` : `${visible.length} players`}
              {groups.some((g) => g.trainsToday) && (
                <span className="ms-2 inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {isAr ? 'عندها حصة النهارده' : 'trains today'}
                </span>
              )}
            </span>
            <span className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void load({ keepDraft: true })}
                className="inline-flex items-center gap-1 font-semibold hover:text-(--text-main)"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isAr ? 'تحديث' : 'Refresh'}
              </button>
              {visible.length > 0 && (
                <button
                  type="button"
                  id="btn-quick-all-present"
                  onClick={markAllVisiblePresent}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  {isAr ? 'حاضر للباقي' : 'Rest present'}
                </button>
              )}
            </span>
          </div>
        </div>

        {/* Players */}
        {players.length === 0 ? (
          <EmptyState
            icon={Users}
            title={isAr ? 'مفيش لاعيبة في الفرع لسه' : 'No players in this branch yet'}
            description={
              isAr
                ? 'سجّل أول لاعب من زرار "لاعب جديد".'
                : 'Register the first one with "New player".'
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Search}
            title={isAr ? 'مفيش لاعب بالاسم ده' : 'No player matches'}
            description={
              isAr
                ? 'جرّب اسم تاني أو سجّله كلاعب جديد.'
                : 'Try another name or register him as new.'
            }
          />
        ) : (
          <ul className="space-y-2" aria-label={isAr ? 'اللاعيبة' : 'Players'}>
            {visible.map((p) => {
              const status = draft.marks[p.id];
              const groupId = groupForPlayer(p, groups, draft);
              const needsGroup = Boolean(status) && !groupId;
              const locked = Boolean(p.today?.locked);
              const isWaiting = locked && !p.today!.sessionId;
              const groupClosed =
                !locked &&
                Boolean(status) &&
                Boolean(groupId) &&
                Boolean(groups.find((g) => g.id === groupId)?.closedToday);
              return (
                <li
                  key={p.id}
                  data-player-id={p.id}
                  className={`rounded-2xl border bg-[var(--bg-surface)] p-3 shadow-sm transition-colors ${
                    locked
                      ? 'border-(--border-subtle) opacity-90'
                      : needsGroup || groupClosed
                        ? 'border-amber-500/60'
                        : status
                          ? 'border-emerald-500/40'
                          : 'border-(--border-subtle)'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--badge-bg) text-sm font-bold text-(--accent-primary)">
                      {p.name.slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-(--text-main)">{p.name}</div>
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {p.groupIds.length === 0 ? (
                          <span className="text-[11px] text-(--text-muted)">
                            {isAr ? 'بدون مجموعة' : 'No group'}
                          </span>
                        ) : (
                          p.groupIds.map((id) => (
                            <span
                              key={id}
                              className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                                status && groupId === id
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-(--bg-surface-subtle) text-(--text-muted)'
                              }`}
                            >
                              {groupName(id)}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-1.5">
                    {STATUS_BUTTONS.map((b) => {
                      const Icon = b.icon;
                      const on = status === b.status;
                      return (
                        <button
                          key={b.status}
                          type="button"
                          aria-pressed={on}
                          disabled={locked}
                          onClick={() => mark(p.id, b.status)}
                          className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-2 text-[11px] font-bold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                            on
                              ? b.on
                              : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-muted) hover:text-(--text-main)'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          {isAr ? b.ar : b.en}
                        </button>
                      );
                    })}
                  </div>

                  {/* Closed session: final; changes go through a request the owner approves (2026-12-28). */}
                  {(locked || groupClosed) && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--bg-surface-subtle) px-2.5 py-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-(--text-muted)">
                        <Lock className="h-3.5 w-3.5" />
                        {isWaiting
                          ? isAr
                            ? 'محفوظ على الجهاز، مستني النت'
                            : 'Kept on this device, waiting to be sent'
                          : locked
                            ? isAr
                              ? 'حصته اتقفلت'
                              : 'His session is closed'
                            : isAr
                              ? 'حصة المجموعة دي اتقفلت النهارده'
                              : "This group's session is closed today"}
                      </span>
                      {!isWaiting && (
                        <button
                          type="button"
                          data-testid={`request-change-${p.id}`}
                          onClick={() => {
                            const sessionId = locked
                              ? p.today!.sessionId
                              : groups.find((g) => g.id === groupId)?.closedSessionId;
                            if (!sessionId) return;
                            setRequesting({
                              sessionId,
                              playerId: p.id,
                              playerName: p.name,
                              status: locked ? p.today!.status : 'UNMARKED',
                            });
                          }}
                          className="rounded-lg border border-(--accent-primary) px-2.5 py-1 font-bold text-(--accent-primary)"
                        >
                          {roster.canCorrectDirectly
                            ? isAr
                              ? 'تعديل'
                              : 'Change'
                            : isAr
                              ? 'طلب تعديل'
                              : 'Request change'}
                        </button>
                      )}
                    </div>
                  )}

                  {!locked && status && (needsGroup || p.groupIds.length !== 1) && (
                    <label className="mt-2 flex items-center gap-2 text-xs">
                      <span
                        className={`shrink-0 font-semibold ${needsGroup ? 'text-amber-600' : 'text-(--text-muted)'}`}
                      >
                        {isAr ? 'اتمرن مع' : 'Trained with'}
                      </span>
                      <select
                        value={groupId ?? ''}
                        onChange={(e) => chooseGroup(p.id, e.target.value)}
                        className="w-full rounded-lg border border-(--border-subtle) bg-(--bg-surface-subtle) px-2 py-1.5 text-xs text-(--text-main) outline-none"
                      >
                        <option value="">{isAr ? 'اختار المجموعة' : 'Choose a group'}</option>
                        {groupOptionsFor(p, groups).map((g) => (
                          <option key={g.id} value={g.id}>
                            {groupLabel(g.id)}
                            {g.trainsToday ? (isAr ? ' (النهارده)' : ' (today)') : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Owner and admins only (the API sends no balance to anyone else); never required. */}
                  {roster.canRecordPayments && p.money && (
                    <QuickPaymentRow
                      playerId={p.id}
                      playerName={p.name}
                      money={p.money}
                      isAr={isAr}
                      currencyLabel={currencyLabel}
                      plans={roster.plans ?? []}
                      unifiedFee={roster.unifiedFee}
                      onSetFee={(fee) => setSubscription(p.id, fee)}
                      entry={payments[p.id] ?? EMPTY_PAYMENT}
                      isSaving={savingPayments.has(p.id)}
                      onChange={(entry) => setPayments((prev) => ({ ...prev, [p.id]: entry }))}
                      onSave={() => void saveTypedPayment(p.id)}
                    />
                  )}
                  {roster.canRecordPayments && Boolean(p.money?.charges) && (
                    <button
                      type="button"
                      data-testid={`quick-charges-${p.id}`}
                      onClick={() => setChargesOf({ id: p.id, name: p.name })}
                      className="mt-1.5 flex w-full items-center justify-between rounded-xl bg-amber-500/10 px-2.5 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300 cursor-pointer"
                    >
                      {isAr
                        ? `عليه مصروفات ${p.money!.charges!.toLocaleString()} ${currencyLabel}`
                        : `Owes ${p.money!.charges!.toLocaleString()} ${currencyLabel} for expenses`}
                      <span className="font-bold underline">
                        {isAr ? 'سجّل إنه دفع' : 'He paid'}
                      </span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Finish bar */}
      <div className="sticky bottom-0 z-20 -mx-4 sm:-mx-6 lg:-mx-8 border-t border-(--border-app) bg-[var(--bg-base)]/95 px-4 sm:px-6 lg:px-8 py-3 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="text-xs text-(--text-muted)">
            <span className="font-bold text-(--text-main)">{markedCount}</span>
            {isAr ? ` من ${players.length} اتحضّروا` : ` of ${players.length} marked`}
            {plan.needGroup.length > 0 && (
              <span className="block text-amber-600 font-semibold">
                {isAr
                  ? `${plan.needGroup.length} محتاجين تختار مجموعتهم`
                  : `${plan.needGroup.length} need a group`}
              </span>
            )}
            {plan.closedGroup.length > 0 && (
              <span className="block text-amber-600 font-semibold">
                {isAr
                  ? `${plan.closedGroup.length} في مجموعة حصتها اتقفلت: ابعت طلب تعديل`
                  : `${plan.closedGroup.length} in a closed session: send a change request`}
              </span>
            )}
            {typedPayments.ready.length > 0 && (
              <span className="block text-emerald-600 font-semibold">
                {isAr
                  ? `${typedTotal.toLocaleString()} ${currencyLabel} مكتوبة وهتتسجل مع الإنهاء`
                  : `${typedTotal.toLocaleString()} ${currencyLabel} typed, recorded on finish`}
              </span>
            )}
            {typedPayments.invalid.length > 0 && (
              <span className="block text-rose-600 font-semibold">
                {isAr
                  ? `${typedPayments.invalid.length} مبلغ غلط أو أكتر من اللي على اللاعب`
                  : `${typedPayments.invalid.length} amount${typedPayments.invalid.length === 1 ? '' : 's'} invalid or more than owed`}
              </span>
            )}
          </div>
          <button
            type="button"
            id="btn-quick-finish"
            disabled={
              plan.marks.length === 0 ||
              plan.needGroup.length > 0 ||
              plan.closedGroup.length > 0 ||
              typedPayments.invalid.length > 0 ||
              savingPayments.size > 0
            }
            onClick={() => setIsConfirmOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <CheckCheck className="h-4 w-4" />
            {isAr ? 'إنهاء التحضير' : 'Finish attendance'}
          </button>
        </div>
      </div>

      <Modal
        isOpen={isConfirmOpen}
        onClose={() => (finishing ? undefined : setIsConfirmOpen(false))}
        size="md"
        title={isAr ? 'إنهاء التحضير' : 'Finish attendance'}
        description={
          isAr
            ? 'هتتحفظ حصة واحدة واللاعيبة جواها متقسمين حسب المجموعات، واللي في المجموعة ومتحضّرش هيتسجل غياب. الحصة هتتقفل نهائي: بعد كده الإداري والمدرب المسموح له بس اللي يعدلوا، والباقي يبعت طلب تعديل.'
            : 'One session is saved with the players split by group; unmarked members are recorded absent. It closes for good: afterwards only admins and allowed coaches change them; others send a request.'
        }
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsConfirmOpen(false)}
              disabled={finishing}
              className="rounded-xl border border-(--border-subtle) px-4 py-2 text-xs font-semibold text-(--text-main) disabled:opacity-50"
            >
              {isAr ? 'رجوع' : 'Back'}
            </button>
            <button
              type="button"
              id="btn-quick-confirm-finish"
              onClick={() => void finish()}
              disabled={finishing}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {finishing ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : isAr ? 'احفظ' : 'Save'}
            </button>
          </div>
        }
      >
        {typedPayments.ready.length > 0 && (
          <p className="rounded-xl bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {isAr
              ? `هيتسجل كمان ${typedTotal.toLocaleString()} ${currencyLabel} مدفوعات من ${typedPayments.ready.length} لاعب`
              : `Payments of ${typedTotal.toLocaleString()} ${currencyLabel} from ${typedPayments.ready.length} player(s) will be recorded too`}
          </p>
        )}
        <ul className="space-y-2">
          {preview.map((g) => (
            <li key={g.groupId} className="rounded-xl border border-(--border-subtle) p-3 text-xs">
              <div className="font-bold text-(--text-main)">{g.groupName}</div>
              <div className="text-(--text-muted) mt-0.5">
                {isAr
                  ? `${g.present} حاضر · ${g.late} متأخر · ${g.absent} غائب · ${g.excused} معذور`
                  : `${g.present} present · ${g.late} late · ${g.absent} absent · ${g.excused} excused`}
              </div>
              {g.unmarkedMembers > 0 && (
                <div className="text-rose-600 mt-0.5">
                  {isAr
                    ? `${g.unmarkedMembers} من المجموعة متحضّروش وهيتسجلوا غياب`
                    : `${g.unmarkedMembers} unmarked members will be recorded absent`}
                </div>
              )}
            </li>
          ))}
        </ul>
      </Modal>

      <RecordExpenseModal
        isOpen={isExpenseOpen}
        onClose={() => setIsExpenseOpen(false)}
        people={roster}
        isAr={isAr}
        currencyLabel={currencyLabel}
        onRecorded={() => void load({ keepDraft: true })}
      />
      <Modal
        isOpen={chargesOf !== null}
        onClose={() => setChargesOf(null)}
        title={isAr ? `مصروفات ${chargesOf?.name ?? ''}` : `Expenses of ${chargesOf?.name ?? ''}`}
      >
        {chargesOf && (
          <PlayerCharges
            playerId={chargesOf.id}
            isAr={isAr}
            currencyLabel={currencyLabel}
            onChanged={(charges) => {
              const money = players.find((p) => p.id === charges.playerId)?.money;
              if (money) updateMoney(charges.playerId, { ...money, charges: charges.outstanding });
            }}
          />
        )}
      </Modal>

      <AttendanceCorrectionDialog
        item={requesting}
        locale={locale}
        canApplyDirectly={Boolean(roster?.canCorrectDirectly)}
        onClose={() => setRequesting(null)}
        onCorrected={() => void load({ keepDraft: true })}
      />

      <QuickNewPlayerModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        locale={isAr ? 'ar' : 'en'}
        groups={newPlayerGroups}
        defaultGroupId={defaultGroupForNew}
        onSubmit={addPlayer}
      >
        {roster.canRecordPayments && (
          <fieldset className="space-y-2">
            <legend className="mb-1 block text-xs font-semibold text-(--text-muted)">
              {isAr ? 'الاشتراك' : 'Subscription'}
            </legend>
            {isNewPlayerFeeOpen ? (
              <SubscriptionFeeFields
                idPrefix="quick-player-subscription"
                plans={roster.plans ?? []}
                unifiedFee={roster.unifiedFee}
                value={newPlayerFee}
                onChange={setNewPlayerFee}
                isAr={isAr}
                currencyLabel={currencyLabel}
              />
            ) : (
              <p className="flex flex-wrap items-center gap-x-3 text-xs text-(--text-main)">
                {roster.unifiedFee
                  ? isAr
                    ? `الاشتراك الموحّد: ${roster.unifiedFee.toLocaleString()} ${currencyLabel} في الشهر`
                    : `Unified subscription: ${roster.unifiedFee.toLocaleString()} ${currencyLabel} a month`
                  : isAr
                    ? 'من غير اشتراك دلوقتي'
                    : 'No subscription for now'}
                <button
                  type="button"
                  onClick={() => setIsNewPlayerFeeOpen(true)}
                  className="font-semibold text-(--accent-primary) hover:underline"
                >
                  {isAr ? 'تعديل الاشتراك' : 'Edit subscription'}
                </button>
              </p>
            )}
          </fieldset>
        )}
      </QuickNewPlayerModal>
    </AppShell>
  );
}
