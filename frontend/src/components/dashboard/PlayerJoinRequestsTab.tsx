'use client';

import { CardGridSkeleton } from '@/components/ui/skeleton';
import React, { useState, useEffect, useCallback } from 'react';
import { useLocale } from '@/contexts/locale-context';
import { useAuth } from '@/contexts/auth-context';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { apiClient } from '@/api/client';
import { useToast } from '../ui/Toast';
import { translateDataString, translateSport } from '@/utils/data-translator';
import {
  UserPlus,
  Clock,
  CheckCircle2,
  XCircle,
  Search,
  Filter,
  Phone,
  Mail,
  Calendar,
  User,
  RefreshCw,
  MessageSquare,
  ShieldAlert,
  GitBranch,
  Users,
  Eye,
} from 'lucide-react';
import {
  Permission,
  type JoinRequestMatch,
  type PlayerJoinRequestItem,
  type BranchSummary,
  type TrainingGroupSummary,
} from '@academy/shared';
import { can } from '@/lib/auth/permissions';
import {
  RequestMatchPicker,
  type MatchChoice,
} from '@/features/players/components/RequestMatchPicker';

type StatusFilter = 'ALL' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUESTED';

const statusConfig = {
  PENDING_REVIEW: {
    ar: 'قيد المراجعة',
    en: 'Pending Review',
    color: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    icon: Clock,
  },
  APPROVED: {
    ar: 'مقبول',
    en: 'Approved',
    color: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    icon: CheckCircle2,
  },
  REJECTED: {
    ar: 'مرفوض',
    en: 'Rejected',
    color: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
    icon: XCircle,
  },
  MORE_INFO_REQUESTED: {
    ar: 'مزيد من المعلومات',
    en: 'More Info Needed',
    color: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    icon: MessageSquare,
  },
} as const;

export function PlayerJoinRequestsTab() {
  const { locale } = useLocale();
  const { user, activeTenant } = useAuth();
  const { toast } = useToast();
  const ar = locale === 'ar';

  const [requests, setRequests] = useState<PlayerJoinRequestItem[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [groups, setGroups] = useState<TrainingGroupSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected request for modal review or viewing
  const [selectedRequest, setSelectedRequest] = useState<PlayerJoinRequestItem | null>(null);
  const [reviewAction, setReviewAction] = useState<'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUESTED'>(
    'APPROVED',
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Registered players who may be this applicant; null while they load or when they could not be loaded.
  const [matches, setMatches] = useState<JoinRequestMatch[] | null>(null);
  const [matchesFailed, setMatchesFailed] = useState(false);
  const [matchChoice, setMatchChoice] = useState<MatchChoice>('');

  // Who may approve/reject: player.application.review (owner, manager, branch manager, receptionist, and a coach
  // whose membership is delegated). Same rule as the API's PermissionsGuard.
  const canReview = can(user, activeTenant, Permission.PLAYER_APPLICATION_REVIEW);
  const isCoachWithoutDelegation =
    activeTenant?.role === 'COACH' && !activeTenant?.canReviewApplications;

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [list, bList, gList] = await Promise.all([
        apiClient.players.listJoinRequests(statusFilter !== 'ALL' ? statusFilter : undefined),
        apiClient.branches.list().catch(() => []),
        apiClient.groups.list().catch(() => ({ items: [] })),
      ]);
      setRequests(list);
      setBranches(bList || []);
      setGroups(gList?.items || []);
      if (bList && bList.length > 0 && bList[0] && !selectedBranchId) {
        setSelectedBranchId(bList[0].id);
      }
    } catch {
      toast.error(ar ? 'فشل تحميل طلبات الانضمام' : 'Failed to load join requests');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, ar, toast, selectedBranchId]);

  useEffect(() => {
    void load();
  }, [load]);
  useApiUpdates(['/players/registration-requests', '/branches', '/groups'], () => void load());

  const reviewedId =
    canReview && selectedRequest?.status === 'PENDING_REVIEW' ? selectedRequest.id : null;
  const loadMatches = useCallback(() => {
    setMatches(null);
    setMatchesFailed(false);
    setMatchChoice('');
    if (!reviewedId) return () => undefined;
    let current = true;
    apiClient.players
      .listJoinRequestMatches(reviewedId)
      .then((found) => current && setMatches(found))
      .catch(() => current && setMatchesFailed(true));
    return () => {
      current = false;
    };
  }, [reviewedId]);
  useEffect(() => loadMatches(), [loadMatches]);

  const linkedPlayerId =
    reviewAction === 'APPROVED' && matchChoice && matchChoice !== 'NEW' ? matchChoice : undefined;
  // An approval waits for the answer: a second record of the same player is hard to undo.
  const needsMatchAnswer =
    reviewAction === 'APPROVED' && (matches === null || (matches.length > 0 && !matchChoice));

  const handleReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest || !canReview || needsMatchAnswer) return;
    setIsSubmitting(true);
    try {
      await apiClient.players.reviewJoinRequest(selectedRequest.id, {
        status: reviewAction,
        branchId: reviewAction === 'APPROVED' ? selectedBranchId || undefined : undefined,
        groupId:
          reviewAction === 'APPROVED' && !linkedPlayerId ? selectedGroupId || undefined : undefined,
        existingPlayerId: linkedPlayerId,
        reviewNotes: reviewNotes.trim() || undefined,
      });
      toast.success(
        linkedPlayerId
          ? ar
            ? `✅ تم قبول الطلب وربط الحساب بملف اللاعب الموجود`
            : `✅ Request approved and linked to the registered player`
          : reviewAction === 'APPROVED'
            ? ar
              ? `✅ تم قبول طلب ${selectedRequest.playerName} وإضافته للأكاديمية بنجاح`
              : `✅ ${selectedRequest.playerName}'s request approved and enrolled successfully`
            : reviewAction === 'REJECTED'
              ? ar
                ? `تم رفض طلب ${selectedRequest.playerName}`
                : `${selectedRequest.playerName}'s request rejected`
              : ar
                ? 'تم طلب معلومات إضافية من المتقدم'
                : 'Additional information requested from applicant',
      );
      setSelectedRequest(null);
      setReviewNotes('');
      await load();
    } catch (err: unknown) {
      toast.error(
        (err as Error)?.message || (ar ? 'فشل مراجعة الطلب' : 'Failed to review request'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const filtered = requests.filter((r) => {
    const q = searchQuery.toLowerCase();
    return (
      !q ||
      r.playerName.toLowerCase().includes(q) ||
      r.contactEmail.toLowerCase().includes(q) ||
      (r.contactPhone && r.contactPhone.includes(q))
    );
  });

  const pendingCount = requests.filter((r) => r.status === 'PENDING_REVIEW').length;
  const filteredGroups = groups.filter((g) => !selectedBranchId || g.branchId === selectedBranchId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-(--text-main) flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-[var(--accent-primary)]" />
            {ar ? 'طلبات انضمام اللاعبين للأكاديمية' : 'Player Academy Join Requests'}
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-400 border border-amber-500/30">
                {pendingCount} {ar ? 'طلب جديد معلق' : 'pending'}
              </span>
            )}
          </h2>
          <p className="text-xs text-(--text-muted) mt-1">
            {ar
              ? 'مراجعة طلبات الانضمام العامة، التدقيق في بيانات اللاعبين وأولياء الأمور، وتوزيعهم على الفروع والفرق الرياضية.'
              : 'Review public join requests, verify player/guardian records, and assign approved players to branches and teams.'}
          </p>
        </div>
        <button
          onClick={() => void load()}
          className="h-9 w-9 flex items-center justify-center rounded-xl border border-(--border-subtle) text-(--text-muted) hover:text-(--text-main) hover:bg-[var(--bg-surface)] transition-colors self-start sm:self-auto shadow-sm"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Delegation Notice for Coach */}
      {isCoachWithoutDelegation && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-400 mt-0.5 shrink-0" />
          <div>
            <h4 className="text-xs font-bold text-amber-700 dark:text-amber-300">
              {ar ? 'وضع المشاهدة فقط (غير مفوض للاعتماد)' : 'Read-only Mode (Delegation Required)'}
            </h4>
            <p className="text-xs text-amber-700/80 dark:text-amber-300/80 mt-0.5">
              {ar
                ? 'يمكنك الاطلاع على طلبات الانضمام وبيانات اللاعبين. لاعتماد الطلبات أو رفضها وتسكين اللاعبين، يلزم الحصول على تفويض مراجعة الطلبات من مالك الأكاديمية.'
                : 'You can inspect join requests. To approve, reject, or assign players, delegation must be granted by the academy owner.'}
            </p>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute inset-s-3 top-1/2 -translate-y-1/2 h-4 w-4 text-(--text-muted)" />
          <input
            type="search"
            value={searchQuery}
            aria-label={locale === 'ar' ? 'بحث في طلبات الانضمام' : 'Search join requests'}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              ar
                ? 'بحث باسم اللاعب، ولي الأمر، أو البريد...'
                : 'Search by player name, guardian, email...'
            }
            className="w-full rounded-xl border border-(--border-app) bg-[var(--bg-surface)] ps-9 pe-4 py-2.5 text-sm text-(--text-main) placeholder:text-(--text-muted) focus:outline-none focus:border-(--accent-primary)/60"
          />
        </div>
        <div className="relative">
          <Filter className="absolute inset-s-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-(--text-muted)" />
          <select
            value={statusFilter}
            aria-label={locale === 'ar' ? 'تصفية حسب الحالة' : 'Filter by status'}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="rounded-xl border border-(--border-app) bg-[var(--bg-surface)] w-full ps-8 pe-8 py-2.5 text-sm text-(--text-main) focus:outline-none focus:border-(--accent-primary)/60"
          >
            <option value="ALL">{ar ? 'جميع الطلبات' : 'All Requests'}</option>
            <option value="PENDING_REVIEW">{ar ? 'قيد المراجعة' : 'Pending Review'}</option>
            <option value="APPROVED">{ar ? 'مقبولة ومفعلة' : 'Approved'}</option>
            <option value="REJECTED">{ar ? 'مرفوضة' : 'Rejected'}</option>
            <option value="MORE_INFO_REQUESTED">{ar ? 'بانتظار معلومات' : 'More Info'}</option>
          </select>
        </div>
      </div>

      {/* Review / Details Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150 overflow-y-auto overscroll-contain">
          <div className="w-full max-w-lg rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-(--border-subtle) pb-3">
              <h3 className="font-bold text-sm text-(--text-main) flex items-center gap-2">
                <User className="h-4 w-4 text-[var(--accent-primary)]" />
                {canReview
                  ? ar
                    ? 'مراجعة واعتماد طلب اللاعب'
                    : 'Review Player Join Request'
                  : ar
                    ? 'تفاصيل طلب الانضمام'
                    : 'Join Request Details'}
              </h3>
              <button
                onClick={() => setSelectedRequest(null)}
                className="h-7 w-7 flex items-center justify-center rounded-lg text-(--text-muted) hover:bg-(--bg-surface-subtle) transition-colors"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </div>

            {/* Application Data Card */}
            <div className="rounded-xl border border-(--border-subtle) bg-(--bg-base) p-4 space-y-2.5 text-xs text-(--text-muted)">
              <div className="flex items-center justify-between pb-2 border-b border-(--border-subtle)">
                <span className="font-semibold text-sm text-(--text-main) flex items-center gap-2">
                  {selectedRequest.playerName}
                  <RequesterBadge requesterType={selectedRequest.requesterType} ar={ar} />
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusConfig[selectedRequest.status as keyof typeof statusConfig]?.color}`}
                >
                  {statusConfig[selectedRequest.status as keyof typeof statusConfig]?.ar ||
                    selectedRequest.status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'البريد الإلكتروني:' : 'Email:'}
                  </span>
                  <span className="font-medium text-(--text-main)">
                    {selectedRequest.contactEmail}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'الهاتف للتواصل:' : 'Phone:'}
                  </span>
                  <span className="font-medium text-(--text-main)">
                    <bdi dir="ltr">{selectedRequest.contactPhone || '—'}</bdi>
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'سنة الميلاد:' : 'Birth year:'}
                  </span>
                  <span className="font-medium text-(--text-main)">
                    {selectedRequest.dateOfBirth ? selectedRequest.dateOfBirth.slice(0, 4) : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'ولي الأمر (للقُصّر):' : 'Guardian:'}
                  </span>
                  <span className="font-medium text-(--text-main)">
                    {selectedRequest.guardianName || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'الجنس:' : 'Gender:'}
                  </span>
                  <span className="font-medium text-(--text-main)">
                    {selectedRequest.gender
                      ? selectedRequest.gender === 'FEMALE'
                        ? ar
                          ? 'أنثى'
                          : 'Female'
                        : ar
                          ? 'ذكر'
                          : 'Male'
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'رقم القميص:' : 'Jersey number:'}
                  </span>
                  <span className="font-medium text-(--text-main)">
                    {selectedRequest.jerseyNumber ?? '—'}
                  </span>
                </div>
                {/* Sent by the API only to staff with players.sensitive.read. */}
                {selectedRequest.nationalId !== undefined && (
                  <div>
                    <span className="text-[10px] text-(--text-muted) block">
                      {ar ? 'الرقم القومي / جواز السفر:' : 'National ID / Passport:'}
                    </span>
                    <span className="font-medium text-(--text-main)">
                      {selectedRequest.nationalId || '—'}
                    </span>
                  </div>
                )}
                {selectedRequest.medicalNotes !== undefined && (
                  <div>
                    <span className="text-[10px] text-(--text-muted) block">
                      {ar ? 'ملاحظات طبية:' : 'Medical notes:'}
                    </span>
                    <span className="font-medium text-(--text-main)">
                      {selectedRequest.medicalNotes || '—'}
                    </span>
                  </div>
                )}
              </div>
              {selectedRequest.reviewNotes && (
                <div className="pt-2 border-t border-(--border-subtle)">
                  <span className="text-[10px] text-(--text-muted) block">
                    {ar ? 'ملاحظات المراجعة والتوثيق:' : 'Review Notes:'}
                  </span>
                  <p className="text-(--text-main) mt-0.5 italic">{selectedRequest.reviewNotes}</p>
                </div>
              )}
              <div className="pt-2 text-[10px] text-(--text-muted)">
                {ar ? 'تاريخ تقديم الطلب:' : 'Submitted at:'}{' '}
                {new Date(selectedRequest.createdAt).toLocaleString(
                  ar ? 'ar-EG-u-nu-latn' : 'en-US',
                )}
              </div>
            </div>

            {/* Decision Form (for authorized reviewers) */}
            {canReview && selectedRequest.status === 'PENDING_REVIEW' ? (
              <form onSubmit={(e) => void handleReview(e)} className="space-y-4 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-(--text-main) mb-2">
                    {ar ? 'القرار الإداري' : 'Administrative Decision'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {
                          value: 'APPROVED',
                          ar: 'قبول وتسكين',
                          en: 'Approve',
                          color: 'border-emerald-500/50 text-emerald-400 bg-emerald-500/10',
                        },
                        {
                          value: 'REJECTED',
                          ar: 'رفض الطلب',
                          en: 'Reject',
                          color: 'border-rose-500/50 text-rose-400 bg-rose-500/10',
                        },
                        {
                          value: 'MORE_INFO_REQUESTED',
                          ar: 'طلب معلومات',
                          en: 'Request Info',
                          color: 'border-blue-500/50 text-blue-400 bg-blue-500/10',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setReviewAction(opt.value)}
                        className={`rounded-xl border py-2.5 text-xs font-bold transition-all ${
                          reviewAction === opt.value
                            ? opt.color + ' ring-2 ring-offset-1 ring-offset-[var(--bg-surface)]'
                            : 'border-(--border-app) text-(--text-muted) hover:border-(--border-subtle)'
                        }`}
                      >
                        {ar ? opt.ar : opt.en}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Is it a player the academy already has? */}
                {reviewAction === 'APPROVED' && matchesFailed && (
                  <div
                    role="alert"
                    className="flex items-center gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400"
                  >
                    <span className="flex-1">
                      {ar
                        ? 'مقدرناش نتأكد إن اللاعب مش مسجل عندك قبل كده.'
                        : 'Could not check whether this player is already registered.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => loadMatches()}
                      className="font-bold underline"
                    >
                      {ar ? 'حاول تاني' : 'Retry'}
                    </button>
                  </div>
                )}
                {reviewAction === 'APPROVED' && matches && matches.length > 0 && (
                  <RequestMatchPicker
                    matches={matches}
                    value={matchChoice}
                    onChange={setMatchChoice}
                    locale={ar ? 'ar' : 'en'}
                  />
                )}

                {/* Branch and Team Selection on Approval (a registered player keeps theirs) */}
                {reviewAction === 'APPROVED' && !linkedPlayerId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-(--bg-base) border border-(--border-subtle)">
                    <div>
                      <label className="block text-xs font-semibold text-(--text-main) mb-1 flex items-center gap-1.5">
                        <GitBranch className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        {ar ? 'الفرع المستهدف' : 'Branch Assignment'}
                      </label>
                      <select
                        value={selectedBranchId}
                        onChange={(e) => {
                          setSelectedBranchId(e.target.value);
                          setSelectedGroupId('');
                        }}
                        className="w-full rounded-lg border border-(--border-app) bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-(--text-main) font-medium focus:outline-none"
                      >
                        <option value="">
                          {ar ? 'اختر الفرع الرياضي...' : 'Select branch...'}
                        </option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {translateDataString(b.name, locale)} (
                            {translateDataString(b.city, locale) || (ar ? 'الفرع' : 'Branch')})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-(--text-main) mb-1 flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        {ar ? 'المجموعة / الفريق (اختياري)' : 'Training Group'}
                      </label>
                      <select
                        value={selectedGroupId}
                        onChange={(e) => setSelectedGroupId(e.target.value)}
                        className="w-full rounded-lg border border-(--border-app) bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-(--text-main) font-medium focus:outline-none"
                      >
                        <option value="">
                          {ar ? 'بدون فريق حالياً (تسكين لاحق)' : 'None (Assign later)'}
                        </option>
                        {filteredGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({translateSport(g.sport, ar ? 'ar' : 'en')})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-(--text-muted) mb-1.5">
                    {ar ? 'ملاحظات وتوثيق القرار (اختياري)' : 'Decision Notes (optional)'}
                  </label>
                  <textarea
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    rows={2}
                    placeholder={
                      reviewAction === 'REJECTED'
                        ? ar
                          ? 'وضح سبب الرفض لإبلاغ المتقدم...'
                          : 'State reason for rejection...'
                        : ar
                          ? 'أدخل أي ملاحظات فنية أو إدارية...'
                          : 'Any technical notes...'
                    }
                    className="w-full rounded-xl border border-(--border-app) bg-(--bg-base) px-3 py-2 text-xs text-(--text-main) placeholder:text-(--text-muted) focus:outline-none focus:border-(--accent-primary)/60 resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRequest(null)}
                    className="flex-1 rounded-xl border border-(--border-app) py-2.5 text-xs font-semibold text-(--text-muted) hover:bg-(--bg-surface-subtle) transition-colors"
                  >
                    {ar ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || needsMatchAnswer}
                    className={`flex-1 rounded-xl py-2.5 text-xs font-bold text-white disabled:opacity-50 transition-all shadow-md ${
                      reviewAction === 'APPROVED'
                        ? 'bg-emerald-600 hover:brightness-110'
                        : reviewAction === 'REJECTED'
                          ? 'bg-rose-600 hover:brightness-110'
                          : 'bg-blue-600 hover:brightness-110'
                    }`}
                  >
                    {isSubmitting
                      ? ar
                        ? 'جارٍ المعالجة...'
                        : 'Processing...'
                      : linkedPlayerId
                        ? ar
                          ? 'اعتماد وربط بالملف الموجود'
                          : 'Approve & Link'
                        : reviewAction === 'APPROVED'
                          ? ar
                            ? 'اعتماد وإضافة اللاعب'
                            : 'Approve & Enroll'
                          : reviewAction === 'REJECTED'
                            ? ar
                              ? 'تأكيد الرفض'
                              : 'Confirm Rejection'
                            : ar
                              ? 'طلب معلومات إضافية'
                              : 'Request Info'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedRequest(null)}
                  className="px-5 py-2 rounded-xl bg-(--bg-surface-subtle) text-xs font-bold text-(--text-main) hover:bg-[var(--border-subtle)]"
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* List */}
      {isLoading ? (
        <CardGridSkeleton count={4} cols={2} />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-(--border-app) bg-[var(--bg-surface)] py-12 text-center">
          <UserPlus className="h-10 w-10 text-(--text-muted)/40 mx-auto mb-3" />
          <p className="text-sm font-semibold text-(--text-main)">
            {searchQuery
              ? ar
                ? 'لا توجد نتائج مطابقة لشروط البحث'
                : 'No matching results found'
              : statusFilter !== 'ALL'
                ? ar
                  ? 'لا توجد طلبات بهذه الحالة المحددة'
                  : 'No applications in this category'
                : ar
                  ? 'لا توجد طلبات انضمام جديدة حتى الآن'
                  : 'No join applications received yet'}
          </p>
          <p className="text-xs text-(--text-muted) mt-1 max-w-sm mx-auto">
            {ar
              ? 'تصل الطلبات تلقائياً عندما يقوم لاعب أو ولي أمر بالتسجيل من البوابة العامة للأكاديمية.'
              : 'Applications will appear here automatically when players submit join requests through the public portal.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => {
            const cfg = statusConfig[req.status as keyof typeof statusConfig];
            const StatusIcon = cfg?.icon ?? Clock;

            return (
              <div
                key={req.id}
                className="rounded-xl border border-(--border-app) bg-[var(--bg-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[var(--accent-primary)]/40 transition-colors shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-(--badge-bg) border border-(--border-subtle) flex items-center justify-center text-sm font-bold text-[var(--accent-primary)] shrink-0">
                    {req.playerName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="font-semibold text-sm text-(--text-main) flex items-center gap-2">
                      <span>{req.playerName}</span>
                      <RequesterBadge requesterType={req.requesterType} ar={ar} />
                      {req.guardianName && (
                        <span className="text-[10px] text-(--text-muted) font-normal">
                          ({ar ? 'ولي الأمر:' : 'Guardian:'} {req.guardianName})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 flex-wrap text-xs text-(--text-muted)">
                      <span className="flex items-center gap-1">
                        <Mail className="h-3 w-3 text-(--text-muted)" />
                        {req.contactEmail}
                      </span>
                      {req.contactPhone && (
                        <span className="flex items-center gap-1 font-mono">
                          <Phone className="h-3 w-3 text-(--text-muted)" />
                          <bdi dir="ltr">{req.contactPhone}</bdi>
                        </span>
                      )}
                      {req.dateOfBirth && (
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-(--text-muted)" />
                          {new Date(req.dateOfBirth).toLocaleDateString(
                            ar ? 'ar-EG-u-nu-latn' : 'en-US',
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${cfg?.color}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        {cfg ? (ar ? cfg.ar : cfg.en) : req.status}
                      </span>
                      <span className="text-[10px] text-(--text-muted)">
                        {new Date(req.createdAt).toLocaleDateString(
                          ar ? 'ar-EG-u-nu-latn' : 'en-US',
                          {
                            dateStyle: 'medium',
                          },
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                  {canReview && req.status === 'PENDING_REVIEW' ? (
                    <button
                      onClick={() => {
                        setSelectedRequest(req);
                        setReviewAction('APPROVED');
                        setReviewNotes('');
                      }}
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:brightness-110 transition-all"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {ar ? 'مراجعة واتخاذ قرار' : 'Review & Decide'}
                    </button>
                  ) : (
                    <button
                      onClick={() => setSelectedRequest(req)}
                      className="flex items-center gap-1 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-1.5 text-xs font-semibold text-(--text-main) hover:bg-[var(--border-subtle)] transition-colors"
                    >
                      <Eye className="h-3.5 w-3.5 text-(--text-muted)" />
                      {ar ? 'عرض التفاصيل' : 'View Details'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Who submitted the join request (K6). On approval the applicant's account is linked to the player record (PLAYER) or
 * to the child's guardian record (GUARDIAN). Requests sent before K6 have no account and show no badge.
 */
function RequesterBadge({
  requesterType,
  ar,
}: {
  requesterType?: 'PLAYER' | 'GUARDIAN';
  ar: boolean;
}) {
  if (!requesterType) return null;
  const isGuardian = requesterType === 'GUARDIAN';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${
        isGuardian
          ? 'border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-300'
          : 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300'
      }`}
    >
      {isGuardian
        ? ar
          ? 'مقدّم من ولي الأمر'
          : 'By guardian'
        : ar
          ? 'مقدّم من اللاعب'
          : 'By player'}
    </span>
  );
}
