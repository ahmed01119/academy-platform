'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { useLocale } from '@/contexts/locale-context';
import { AppShell } from '../../../components/layout/AppShell';
import { PageSkeleton } from '@/components/ui/skeleton';
import { useToast } from '../../../components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { api } from '@/api/client';
import type { PlayerSummary, TrainingGroupDetails } from '@academy/shared';
import { translateDataString } from '@/utils/data-translator';
import { Permission } from '@academy/shared';
import { can } from '@/lib/auth/permissions';
import { GroupCalendarPanel } from '@/features/groups/components/GroupCalendarPanel';
import {
  Users,
  CalendarCheck,
  Calendar,
  Clock,
  MapPin,
  Plus,
  Trash2,
  ShieldCheck,
  AlertCircle,
  Building2,
  X,
  UserPlus,
} from 'lucide-react';
import { localDateString } from '@/lib/dates';
import { getErrorMessage } from '@/lib/http/api-error';
import { QuickNewPlayerModal } from '@/features/players/components/QuickNewPlayerModal';
import { buildCreatePlayerPayload } from '@/features/players/new-player-form';
import type { PlayerProfileFieldValues } from '@/features/players/player-profile-fields';

const DAYS_OF_WEEK_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DAYS_OF_WEEK_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export default function GroupDetailsPage() {
  const params = useParams();
  const groupId = params.id as string;
  const { user, activeTenant, isLoading } = useAuth();
  const { t, locale } = useLocale();
  const isAr = locale === 'ar';
  const DAYS_OF_WEEK = isAr ? DAYS_OF_WEEK_AR : DAYS_OF_WEEK_EN;
  const { toast } = useToast();
  const requestConfirmation = useConfirm();

  const [group, setGroup] = useState<TrainingGroupDetails | null>(null);
  const [activeTab, setActiveTab] = useState<'members' | 'coaches' | 'schedules'>('members');
  const [isFetching, setIsFetching] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modals state
  const [isAddMemberModalOpen, setIsAddMemberModalOpen] = useState(false);
  const [isNewPlayerModalOpen, setIsNewPlayerModalOpen] = useState(false);
  const [isAddCoachModalOpen, setIsAddCoachModalOpen] = useState(false);
  const [isAddScheduleModalOpen, setIsAddScheduleModalOpen] = useState(false);

  // Available staff and branch players for assignment
  const [availableStaff, setAvailableStaff] = useState<
    Array<{ id: string; role: string; user: { id: string; name: string; email: string } }>
  >([]);
  const [availablePlayers, setAvailablePlayers] = useState<PlayerSummary[]>([]);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Form States
  const [selectedPlayerId, setSelectedPlayerId] = useState('');
  const [selectedCoachUserId, setSelectedCoachUserId] = useState('');
  const [isHeadCoach, setIsHeadCoach] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({
    dayOfWeek: 0,
    startTime: '17:00',
    endTime: '18:30',
    location: isAr ? 'الملعب الرئيسي' : 'Main Ground',
  });

  useAccessGuard('authenticated');

  const loadGroupDetails = useCallback(async () => {
    if (!groupId) return;
    setIsFetching(true);
    setErrorMsg(null);
    try {
      const data = await api.groups.get(groupId);
      setGroup(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isAr
            ? 'فشل تحميل بيانات المجموعة'
            : 'Failed to load group details',
      );
    } finally {
      setIsFetching(false);
    }
  }, [groupId, isAr]);

  useEffect(() => {
    if (user && activeTenant && groupId) {
      void loadGroupDetails();
    }
  }, [user, activeTenant, groupId, loadGroupDetails]);
  useApiUpdates([`/groups/${groupId}`], () => void loadGroupDetails());

  // Load available coaches when opening coach modal
  const handleOpenAddCoachModal = async () => {
    setActionError(null);
    try {
      const staff = await api.tenancy.listStaff();
      const coaches = staff.filter((s) => s.role === 'COACH' || s.role === 'MANAGER');
      setAvailableStaff(coaches);
      const firstCoach = coaches[0];
      if (firstCoach) {
        setSelectedCoachUserId(firstCoach.user.id);
      }
      setIsAddCoachModalOpen(true);
    } catch (err) {
      console.error('Failed to load staff:', err);
    }
  };

  // Load available branch players when opening member modal
  const handleOpenAddMemberModal = async () => {
    if (!group) return;
    setActionError(null);
    try {
      const res = await api.players.list({
        branchId: group.branchId,
        limit: 100,
      });
      // Filter out players already in the group
      const existingPlayerIds = new Set(group.members.map((m) => m.playerId));
      const candidates = res.items.filter((p) => !existingPlayerIds.has(p.id));
      setAvailablePlayers(candidates);
      const firstCandidate = candidates[0];
      if (firstCandidate) {
        setSelectedPlayerId(firstCandidate.id);
      }
      setIsAddMemberModalOpen(true);
    } catch (err) {
      console.error('Failed to load players:', err);
    }
  };

  // Owner decision 2026-12-28: a new player can join the group straight from here (register + join in one step).
  const canRegisterIntoGroup =
    can(user, activeTenant, Permission.PLAYERS_CREATE) &&
    can(user, activeTenant, Permission.GROUPS_MANAGE);

  const handleRegisterIntoGroup = async (values: PlayerProfileFieldValues) => {
    if (!group) return;
    const created = await api.players.create(
      buildCreatePlayerPayload(
        { ...values, branchId: group.branchId, enrollmentStartDate: '' },
        isAr ? 'ar' : 'en',
        group.sport,
      ),
    );
    await api.groups.assignPlayer(groupId, { playerId: created.id, startDate: localDateString() });
    setIsNewPlayerModalOpen(false);
    toast.success(
      isAr
        ? `اتسجل ${created.firstName} ${created.lastName} واتضاف للمجموعة`
        : `${created.firstName} ${created.lastName} registered and added to the group`,
    );
    await loadGroupDetails();
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlayerId) {
      setActionError(isAr ? 'يرجى تحديد لاعب من القائمة' : 'Please select a player from the list');
      return;
    }
    setSubmittingAction(true);
    setActionError(null);
    try {
      await api.groups.assignPlayer(groupId, {
        playerId: selectedPlayerId,
        startDate: localDateString(),
      });
      setIsAddMemberModalOpen(false);
      toast.success(
        isAr ? 'تمت إضافة اللاعب للمجموعة التدريبية بنجاح' : 'Player added to squad successfully',
      );
      await loadGroupDetails();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'فشل إضافة اللاعب للمجموعة'
            : 'Failed to add player to squad',
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRemoveMember = async (playerId: string, playerName: string) => {
    if (
      !(await requestConfirmation({
        message: isAr
          ? `هل أنت متأكد من إزالة اللاعب "${playerName}" من هذه المجموعة؟`
          : `Are you sure you want to remove athlete "${playerName}" from this squad?`,
        isDestructive: true,
      }))
    ) {
      return;
    }
    try {
      await api.groups.removePlayer(groupId, playerId);
      toast.success(
        isAr
          ? `تمت إزالة اللاعب "${playerName}" من المجموعة بنجاح`
          : `Athlete "${playerName}" removed from squad`,
      );
      await loadGroupDetails();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : isAr ? 'فشل إزالة اللاعب' : 'Failed to remove player',
      );
    }
  };

  const handleAssignCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCoachUserId) {
      setActionError(isAr ? 'يرجى تحديد مدرب من القائمة' : 'Please select a coach from the list');
      return;
    }
    setSubmittingAction(true);
    setActionError(null);
    try {
      await api.groups.assignCoach(groupId, {
        coachUserId: selectedCoachUserId,
        isHeadCoach,
      });
      setIsAddCoachModalOpen(false);
      toast.success(
        isAr ? 'تم تعيين المدرب للمجموعة التدريبية بنجاح' : 'Coach assigned to squad successfully',
      );
      await loadGroupDetails();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'فشل تعيين المدرب للمجموعة'
            : 'Failed to assign coach',
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRemoveCoach = async (coachUserId: string, coachName: string) => {
    if (
      !(await requestConfirmation({
        message: isAr
          ? `هل أنت متأكد من إزالة المدرب "${coachName}" من تدريب المجموعة؟`
          : `Are you sure you want to remove coach "${coachName}" from this squad?`,
        isDestructive: true,
      }))
    ) {
      return;
    }
    try {
      await api.groups.removeCoach(groupId, coachUserId);
      toast.success(
        isAr
          ? `تمت إزالة المدرب "${coachName}" من تدريب المجموعة`
          : `Coach "${coachName}" removed from squad`,
      );
      await loadGroupDetails();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : isAr ? 'فشل إزالة المدرب' : 'Failed to remove coach',
      );
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAction(true);
    setActionError(null);
    try {
      await api.groups.createSchedule(groupId, {
        dayOfWeek: Number(scheduleForm.dayOfWeek),
        startTime: scheduleForm.startTime,
        endTime: scheduleForm.endTime,
        location: scheduleForm.location.trim() || undefined,
      });
      setIsAddScheduleModalOpen(false);
      toast.success(
        isAr
          ? 'تمت إضافة الموعد التدريبي الأسبوعي بنجاح'
          : 'Weekly training schedule added successfully',
      );
      await loadGroupDetails();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'فشل إضافة الموعد التدريبي'
            : 'Failed to add weekly schedule',
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    if (
      !(await requestConfirmation({
        message: isAr
          ? 'هل أنت متأكد من حذف هذا الموعد التدريبي الأسبوعي؟'
          : 'Are you sure you want to delete this weekly schedule?',
        isDestructive: true,
      }))
    ) {
      return;
    }
    try {
      await api.groups.deleteSchedule(groupId, scheduleId);
      toast.success(
        isAr ? 'تم حذف الموعد التدريبي الأسبوعي' : 'Weekly schedule deleted successfully',
      );
      await loadGroupDetails();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : isAr
            ? 'فشل حذف الموعد التدريبي'
            : 'Failed to delete schedule',
      );
    }
  };

  // Skeleton only until the group is first loaded: later refreshes (after adding a player, changing the timetable...)
  // keep the page on screen instead of blanking it, so nothing jumps and open panels keep their state.
  if (isLoading || (isFetching && !group)) {
    return (
      <AppShell>
        <PageSkeleton variant="detail" />
      </AppShell>
    );
  }

  if (errorMsg || !group) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-16 text-center space-y-4">
          <div className="h-12 w-12 rounded-2xl bg-red-500/10 text-red-500 flex items-center justify-center mx-auto">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-(--text-main)">لم نتمكن من العثور على المجموعة</h2>
          <p className="text-sm text-(--text-muted)">
            {errorMsg || 'المجموعة غير موجودة أو تم حذفها'}
          </p>
          <Link
            href="/groups"
            className="inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-4 py-2 text-xs font-semibold hover:brightness-110"
          >
            {locale === 'ar' ? 'العودة لقائمة المجموعات' : 'Back to groups'}
          </Link>
        </div>
      </AppShell>
    );
  }

  const capacity = group.capacity || null;
  const fillPercentage = capacity
    ? Math.min(100, Math.round((group.memberCount / capacity) * 100))
    : 0;

  return (
    <AppShell breadcrumbs={[{ label: t('nav.groups'), href: '/groups' }, { label: group.name }]}>
      <div className="space-y-8">
        {/* Hero Group Card */}
        <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm relative overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                    group.status === 'ACTIVE'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                  }`}
                >
                  {group.status === 'ACTIVE'
                    ? isAr
                      ? 'مجموعة نشطة'
                      : 'Active Squad'
                    : isAr
                      ? 'غير نشطة'
                      : 'Inactive'}
                </span>
                {group.ageCategory && (
                  <span className="rounded-full bg-(--bg-surface-subtle) px-2.5 py-0.5 text-xs font-medium text-(--text-muted) border border-(--border-subtle)">
                    {group.ageCategory}
                  </span>
                )}
                <span className="flex items-center gap-1 text-xs text-(--text-muted)">
                  <Building2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  {group.branchName}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-(--text-main)">
                {group.name}
              </h1>
              {group.description && (
                <p className="text-sm text-(--text-muted) max-w-2xl">{group.description}</p>
              )}
            </div>

            {/* Capacity & Quick Actions */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
              <div className="rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-4 min-w-[200px] space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-(--text-muted)">سعة الفريق:</span>
                  <span className="font-bold text-(--text-main)">
                    {group.members.length} {capacity ? `/ ${capacity}` : 'لاعب'}
                  </span>
                </div>
                {capacity && (
                  <div className="h-2 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        group.members.length >= capacity ? 'bg-red-500' : 'bg-(--accent-primary)'
                      }`}
                      style={{ width: `${fillPercentage}%` }}
                    />
                  </div>
                )}
              </div>

              {can(user, activeTenant, Permission.ATTENDANCE_MARK) && (
                <Link
                  href={`/sessions?groupId=${group.id}&branchId=${group.branchId}&create=true`}
                  id="btn-start-session"
                  className="flex items-center justify-center gap-2 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-5 py-3 text-xs font-bold shadow-sm hover:brightness-110 transition-all cursor-pointer"
                >
                  <CalendarCheck className="h-4 w-4" />
                  <span>{isAr ? 'بدء حصة تدريبية فورية' : 'Start Instant Session'}</span>
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-(--border-subtle)">
          <button
            type="button"
            id="tab-btn-members"
            onClick={() => setActiveTab('members')}
            className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'members'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-(--bg-surface-subtle)'
                : 'border-transparent text-(--text-muted) hover:text-(--text-main)'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>
              {isAr
                ? `قائمة اللاعبين (${group.members.length})`
                : `Athletes Roster (${group.members.length})`}
            </span>
          </button>

          <button
            type="button"
            id="tab-btn-coaches"
            onClick={() => setActiveTab('coaches')}
            className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'coaches'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-(--bg-surface-subtle)'
                : 'border-transparent text-(--text-muted) hover:text-(--text-main)'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>
              {isAr
                ? `الكادر التدريبي (${group.coaches.length})`
                : `Coaching Staff (${group.coaches.length})`}
            </span>
          </button>

          <button
            type="button"
            id="tab-btn-schedules"
            onClick={() => setActiveTab('schedules')}
            className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'schedules'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-(--bg-surface-subtle)'
                : 'border-transparent text-(--text-muted) hover:text-(--text-main)'
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>
              {isAr
                ? `جدول المواعيد الأسبوعية (${group.schedules.length})`
                : `Weekly Schedule (${group.schedules.length})`}
            </span>
          </button>
        </div>

        {/* TAB 1: MEMBERS */}
        {activeTab === 'members' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-(--text-main)">
                  {locale === 'ar' ? 'اللاعبين المقيدين بالمجموعة' : 'Players in this group'}
                </h3>
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar'
                    ? 'هؤلاء اللاعبين سيتم إدراجهم تلقائياً في كشف الحضور عند بدء أي حصة تدريبية للمجموعة.'
                    : 'These players are added to the attendance roster automatically whenever a session of this group starts.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {canRegisterIntoGroup && (
                  <button
                    type="button"
                    id="btn-open-new-player"
                    onClick={() => setIsNewPlayerModalOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl border border-(--accent-primary) text-(--accent-primary) px-3.5 py-2 text-xs font-semibold hover:bg-(--accent-primary)/10 transition-all cursor-pointer"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>{isAr ? 'لاعب جديد' : 'New player'}</span>
                  </button>
                )}
                <button
                  type="button"
                  id="btn-open-add-member"
                  onClick={handleOpenAddMemberModal}
                  className="flex items-center gap-1.5 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-3.5 py-2 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{isAr ? 'إضافة لاعب للمجموعة' : 'Add Athlete to Squad'}</span>
                </button>
              </div>
            </div>

            {group.members.length === 0 ? (
              <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-10 text-center text-(--text-muted) space-y-3">
                <Users className="h-8 w-8 mx-auto text-[var(--accent-primary)]" />
                <p className="text-sm font-semibold text-(--text-main)">
                  {locale === 'ar'
                    ? 'لا يوجد لاعبين مقيدين بالمجموعة حتى الآن'
                    : 'No players in this group yet'}
                </p>
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar'
                    ? `أضف اللاعبين المسجلين في فرع ${group.branchName} إلى هذه المجموعة.`
                    : `Add players registered at ${group.branchName} to this group.`}
                </p>
                <button
                  type="button"
                  onClick={handleOpenAddMemberModal}
                  className="rounded-xl border border-[var(--accent-primary)] bg-(--accent-primary)/10 px-4 py-2 text-xs font-semibold text-[var(--accent-primary)] hover:bg-(--accent-primary)/20 transition-all cursor-pointer"
                >
                  {locale === 'ar' ? 'إضافة أول لاعب' : 'Add the first player'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {group.members.map((member) => (
                  <div
                    key={member.id}
                    id={`member-card-${member.playerId}`}
                    className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-4 flex items-center justify-between gap-3 shadow-sm hover:border-[var(--accent-primary)]/40 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                        {member.playerName.slice(0, 2)}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-(--text-main)">
                          {member.playerName}
                        </h4>
                        <div className="flex items-center gap-2 text-[11px] text-(--text-muted) mt-0.5">
                          <span>
                            {member.playerGender === 'MALE'
                              ? isAr
                                ? 'ذكر'
                                : 'Male'
                              : isAr
                                ? 'أنثى'
                                : 'Female'}
                          </span>
                          <span>•</span>
                          <span>
                            {isAr ? 'مواليد' : 'DOB'} {member.playerDateOfBirth}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      id={`btn-remove-member-${member.playerId}`}
                      onClick={() => handleRemoveMember(member.playerId, member.playerName)}
                      className="p-2 rounded-xl text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      title={isAr ? 'إزالة اللاعب من المجموعة' : 'Remove athlete from squad'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: COACHES */}
        {activeTab === 'coaches' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-(--text-main)">
                  {locale === 'ar'
                    ? 'المدربين المسؤولين عن المجموعة'
                    : 'Coaches responsible for this group'}
                </h3>
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar'
                    ? 'المدرب المعين يتمتع بصلاحية أخذ الحضور وإدارة جلسات وتدريبات هذه المجموعة.'
                    : 'An assigned coach can take attendance and run the sessions and training of this group.'}
                </p>
              </div>
              <button
                type="button"
                id="btn-open-add-coach"
                onClick={handleOpenAddCoachModal}
                className="flex items-center gap-1.5 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-3.5 py-2 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{isAr ? 'تعيين مدرب للمجموعة' : 'Assign Coach'}</span>
              </button>
            </div>

            {group.coaches.length === 0 ? (
              <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-10 text-center text-(--text-muted) space-y-3">
                <ShieldCheck className="h-8 w-8 mx-auto text-[var(--accent-primary)]" />
                <p className="text-sm font-semibold text-(--text-main)">
                  {locale === 'ar'
                    ? 'لم يتم تعيين أي مدرب لهذه المجموعة بعد'
                    : 'No coach assigned to this group yet'}
                </p>
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar'
                    ? 'قم بتعيين مدرب رئيسي للإشراف الفني وأخذ حضور الحصص.'
                    : 'Assign a head coach to supervise training and take attendance.'}
                </p>
                <button
                  type="button"
                  onClick={handleOpenAddCoachModal}
                  className="rounded-xl border border-[var(--accent-primary)] bg-(--accent-primary)/10 px-4 py-2 text-xs font-semibold text-[var(--accent-primary)] hover:bg-(--accent-primary)/20 transition-all cursor-pointer"
                >
                  {locale === 'ar' ? 'تعيين مدرب الآن' : 'Assign a coach now'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {group.coaches.map((c) => (
                  <div
                    key={c.id}
                    id={`coach-card-${c.coachUserId}`}
                    className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 space-y-3 shadow-sm hover:border-[var(--accent-primary)]/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold">
                          {c.coachName.slice(0, 2)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-bold text-(--text-main)">{c.coachName}</h4>
                            {c.isHeadCoach && (
                              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                {locale === 'ar' ? 'مدرب رئيسي' : 'Head coach'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-(--text-muted) mt-0.5">{c.coachEmail}</p>
                        </div>
                      </div>

                      <button
                        type="button"
                        id={`btn-remove-coach-${c.coachUserId}`}
                        onClick={() => handleRemoveCoach(c.coachUserId, c.coachName)}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                        title={isAr ? 'إزالة المدرب من المجموعة' : 'Remove coach from squad'}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SCHEDULES */}
        {activeTab === 'schedules' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-(--text-main)">
                  {locale === 'ar' ? 'المواعيد التدريبية الأسبوعية' : 'Weekly training schedule'}
                </h3>
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar'
                    ? 'أوقات التمارين الدورية التي تكرر أسبوعياً لهذه المجموعة على أرض الملعب.'
                    : 'Recurring weekly training times for this group on the pitch.'}
                </p>
              </div>
              <button
                type="button"
                id="btn-open-add-schedule"
                onClick={() => {
                  setActionError(null);
                  setIsAddScheduleModalOpen(true);
                }}
                className="flex items-center gap-1.5 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-3.5 py-2 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{isAr ? 'إضافة موعد تدريبي' : 'Add Pitch Schedule'}</span>
              </button>
            </div>

            {group.schedules.length === 0 ? (
              <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-10 text-center text-(--text-muted) space-y-3">
                <Clock className="h-8 w-8 mx-auto text-[var(--accent-primary)]" />
                <p className="text-sm font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'لا توجد مواعيد أسبوعية مسجلة' : 'No weekly schedule yet'}
                </p>
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar'
                    ? 'أضف أيام وساعات التمرين المنتظمة لتسهيل إنشاء الحصص التدريبية.'
                    : 'Add the regular training days and times to make creating sessions easier.'}
                </p>
                <button
                  type="button"
                  onClick={() => setIsAddScheduleModalOpen(true)}
                  className="rounded-xl border border-[var(--accent-primary)] bg-(--accent-primary)/10 px-4 py-2 text-xs font-semibold text-[var(--accent-primary)] hover:bg-(--accent-primary)/20 transition-all cursor-pointer"
                >
                  {locale === 'ar' ? 'إضافة أول موعد' : 'Add the first time slot'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {group.schedules.map((s) => (
                  <div
                    key={s.id}
                    id={`schedule-card-${s.id}`}
                    className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 space-y-3 shadow-sm hover:border-[var(--accent-primary)]/40 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-(--accent-primary)/10 text-[var(--accent-primary)]">
                          <Calendar className="h-4 w-4" />
                        </span>
                        <span className="font-bold text-(--text-main) text-base">
                          {isAr ? `يوم ${DAYS_OF_WEEK[s.dayOfWeek]}` : DAYS_OF_WEEK[s.dayOfWeek]}
                        </span>
                      </div>
                      <button
                        type="button"
                        id={`btn-delete-schedule-${s.id}`}
                        onClick={() => handleDeleteSchedule(s.id)}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                        title={isAr ? 'حذف الموعد التدريبي' : 'Delete weekly schedule'}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="space-y-1.5 text-xs text-(--text-muted)">
                      <div className="flex items-center gap-2 text-(--text-main) font-medium">
                        <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        <span>
                          {isAr
                            ? `من ${s.startTime} إلى ${s.endTime}`
                            : `${s.startTime} - ${s.endTime}`}
                        </span>
                      </div>
                      {s.location && (
                        <div className="flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          <span>
                            {isAr ? 'الموقع: ' : 'Location: '}
                            {translateDataString(s.location, locale)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <GroupCalendarPanel
              groupId={groupId}
              schedules={group.schedules}
              locale={isAr ? 'ar' : 'en'}
              canManage={can(user, activeTenant, Permission.GROUPS_MANAGE)}
              onSlotsChanged={() => void loadGroupDetails()}
            />
          </div>
        )}
      </div>

      {/* MODAL: ADD MEMBER */}
      {isAddMemberModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-contain">
          <div className="w-full max-w-md rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 shadow-2xl relative space-y-5">
            <div className="flex items-center justify-between border-b border-(--border-subtle) pb-4">
              <h3 className="text-base font-bold text-(--text-main)">
                {isAr ? 'إضافة لاعب للمجموعة التدريبية' : 'Add Athlete to Training Squad'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddMemberModalOpen(false)}
                className="p-1 text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {actionError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                {actionError}
              </div>
            )}

            <form onSubmit={handleAssignMember} className="space-y-4">
              <div>
                <label
                  htmlFor="select-member-player"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {isAr
                    ? `اختر اللاعب (من مقيدي فرع ${group.branchName})`
                    : `Select athlete (enrolled in ${translateDataString(group.branchName, locale)})`}
                </label>
                {availablePlayers.length === 0 ? (
                  <p className="text-xs text-amber-500">
                    {isAr
                      ? 'لا يوجد لاعبين غير معينين في هذا الفرع حالياً.'
                      : 'No unassigned athletes in this branch currently.'}
                  </p>
                ) : (
                  <select
                    id="select-member-player"
                    value={selectedPlayerId}
                    onChange={(e) => setSelectedPlayerId(e.target.value)}
                    required
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                  >
                    {availablePlayers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.firstName} {p.lastName} (
                        {p.gender === 'MALE' ? (isAr ? 'ذكر' : 'Male') : isAr ? 'أنثى' : 'Female'} -{' '}
                        {isAr ? 'مواليد' : 'DOB'} {p.dateOfBirth})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-(--border-subtle)">
                <button
                  type="button"
                  onClick={() => setIsAddMemberModalOpen(false)}
                  className="px-4 py-2 text-xs text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  id="btn-submit-add-member"
                  disabled={submittingAction || availablePlayers.length === 0}
                  className="rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-4 py-2 text-xs font-bold hover:brightness-110 disabled:opacity-50 cursor-pointer"
                >
                  {submittingAction
                    ? isAr
                      ? 'جارٍ الحفظ...'
                      : 'Adding...'
                    : isAr
                      ? 'تأكيد الإضافة'
                      : 'Confirm Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD COACH */}
      {isAddCoachModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-contain">
          <div className="w-full max-w-md rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 shadow-2xl relative space-y-5">
            <div className="flex items-center justify-between border-b border-(--border-subtle) pb-4">
              <h3 className="text-base font-bold text-(--text-main)">
                {isAr ? 'تعيين مدرب للمجموعة' : 'Assign Squad Coach'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddCoachModalOpen(false)}
                className="p-1 text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {actionError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                {actionError}
              </div>
            )}

            <form onSubmit={handleAssignCoach} className="space-y-4">
              <div>
                <label
                  htmlFor="select-coach-user"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {isAr ? 'اختر المدرب من طاقم الأكاديمية' : 'Select coach from academy staff'}
                </label>
                {availableStaff.length === 0 ? (
                  <p className="text-xs text-amber-500">
                    {isAr
                      ? 'لا يوجد أعضاء طاقم بدور مدرب متاحين حالياً.'
                      : 'No available coaching staff found.'}
                  </p>
                ) : (
                  <select
                    id="select-coach-user"
                    value={selectedCoachUserId}
                    onChange={(e) => setSelectedCoachUserId(e.target.value)}
                    required
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                  >
                    {availableStaff.map((s) => (
                      <option key={s.user.id} value={s.user.id}>
                        {s.user.name} ({s.user.email})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="checkbox-head-coach"
                  checked={isHeadCoach}
                  onChange={(e) => setIsHeadCoach(e.target.checked)}
                  className="rounded border-(--border-subtle) bg-(--bg-surface-subtle) text-[var(--accent-primary)] focus:ring-(--accent-primary)"
                />
                <label htmlFor="checkbox-head-coach" className="text-xs text-(--text-main)">
                  {isAr ? 'تعيين كمدرب رئيسي للمجموعة (Head Coach)' : 'Assign as Head Coach'}
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-(--border-subtle)">
                <button
                  type="button"
                  onClick={() => setIsAddCoachModalOpen(false)}
                  className="px-4 py-2 text-xs text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  id="btn-submit-add-coach"
                  disabled={submittingAction || availableStaff.length === 0}
                  className="rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-4 py-2 text-xs font-bold hover:brightness-110 disabled:opacity-50 cursor-pointer"
                >
                  {submittingAction
                    ? isAr
                      ? 'جارٍ الحفظ...'
                      : 'Assigning...'
                    : isAr
                      ? 'تأكيد التعيين'
                      : 'Confirm Assign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD SCHEDULE */}
      {isAddScheduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-contain">
          <div className="w-full max-w-md rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 shadow-2xl relative space-y-5">
            <div className="flex items-center justify-between border-b border-(--border-subtle) pb-4">
              <h3 className="text-base font-bold text-(--text-main)">
                {isAr ? 'إضافة موعد تدريبي أسبوعي' : 'Add Weekly Pitch Schedule'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddScheduleModalOpen(false)}
                className="p-1 text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {actionError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                {actionError}
              </div>
            )}

            <form onSubmit={handleCreateSchedule} className="space-y-4">
              <div>
                <label
                  htmlFor="select-schedule-day"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {locale === 'ar' ? 'يوم الأسبوع' : 'Day of week'}
                </label>
                <select
                  id="select-schedule-day"
                  value={scheduleForm.dayOfWeek}
                  onChange={(e) =>
                    setScheduleForm({ ...scheduleForm, dayOfWeek: Number(e.target.value) })
                  }
                  required
                  className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                >
                  {DAYS_OF_WEEK.map((day, idx) => (
                    <option key={idx} value={idx}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="input-start-time"
                    className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                  >
                    {locale === 'ar' ? 'وقت البدء (HH:MM)' : 'Start time (HH:MM)'}
                  </label>
                  <input
                    type="time"
                    id="input-start-time"
                    value={scheduleForm.startTime}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, startTime: e.target.value })
                    }
                    required
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                  />
                </div>
                <div>
                  <label
                    htmlFor="input-end-time"
                    className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                  >
                    {locale === 'ar' ? 'وقت الانتهاء (HH:MM)' : 'End time (HH:MM)'}
                  </label>
                  <input
                    type="time"
                    id="input-end-time"
                    value={scheduleForm.endTime}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, endTime: e.target.value })}
                    required
                    className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="input-schedule-location"
                  className="block text-xs font-semibold text-(--text-muted) mb-1.5"
                >
                  {locale === 'ar' ? 'المكان / الملعب' : 'Venue / pitch'}
                </label>
                <input
                  type="text"
                  id="input-schedule-location"
                  value={scheduleForm.location}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, location: e.target.value })}
                  placeholder={isAr ? 'اسم الملعب' : 'Pitch name'}
                  className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-(--border-subtle)">
                <button
                  type="button"
                  onClick={() => setIsAddScheduleModalOpen(false)}
                  className="px-4 py-2 text-xs text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  id="btn-submit-add-schedule"
                  disabled={submittingAction}
                  className="rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-4 py-2 text-xs font-bold hover:brightness-110 disabled:opacity-50 cursor-pointer"
                >
                  {submittingAction
                    ? isAr
                      ? 'جارٍ الحفظ...'
                      : 'Saving...'
                    : isAr
                      ? 'حفظ الموعد'
                      : 'Save Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {group && (
        <QuickNewPlayerModal
          isOpen={isNewPlayerModalOpen}
          onClose={() => setIsNewPlayerModalOpen(false)}
          locale={isAr ? 'ar' : 'en'}
          groups={[{ id: group.id, name: group.name }]}
          defaultGroupId={group.id}
          idPrefix="group-new-player"
          onSubmit={async (values) => {
            try {
              await handleRegisterIntoGroup(values);
            } catch (err) {
              throw new Error(
                getErrorMessage(err, isAr ? 'تعذر تسجيل اللاعب' : 'Could not register the player'),
              );
            }
          }}
        />
      )}
    </AppShell>
  );
}
