'use client';

import React, { useState } from 'react';
import { useLocale } from '@/contexts/locale-context';
import { useAuth } from '@/contexts/auth-context';
import apiClient from '@/api/client';
import { useToast } from '../ui/Toast';
import { Shield, UserPlus, Crown, LogOut } from 'lucide-react';
import type { PlatformUserItem, PlatformAcademyItem } from '@academy/shared';
import { InitialPasswordField, isInitialPasswordValid } from '../ui/InitialPasswordField';
import {
  accountCreatedMessage,
  accountCreationErrorMessage,
} from '@/features/auth/account-creation';

interface GovernanceTabProps {
  users: PlatformUserItem[];
  academies: PlatformAcademyItem[];
  onRefresh: () => Promise<void>;
  isLoading: boolean;
}

export function GovernanceTab({
  users,
  academies,
  onRefresh,
  isLoading: _isLoading,
}: GovernanceTabProps) {
  const { user } = useAuth();
  const { locale } = useLocale();
  const { toast } = useToast();

  const isCurrentPlatformOwner = Boolean(user?.isPlatformOwner);

  // Invite Super Admin Modal
  const [isSuperAdminModalOpen, setIsSuperAdminModalOpen] = useState(false);
  const [saName, setSaName] = useState('');
  const [saEmail, setSaEmail] = useState('');
  const [saPassword, setSaPassword] = useState('');
  const [isSubmittingSa, setIsSubmittingSa] = useState(false);

  // Invite User Modal
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [userRole, setUserRole] = useState<'OWNER' | 'MANAGER'>('MANAGER');
  const [userTenantId, setUserTenantId] = useState<string>(academies[0]?.id || '');
  const [isSubmittingUser, setIsSubmittingUser] = useState(false);

  const superAdmins = users.filter((u) => u.isPlatformSuperAdmin || u.isPlatformOwner);
  const weakPasswordMessage =
    locale === 'ar'
      ? 'كلمة المرور لازم تكون 8 حروف على الأقل وفيها حرف كبير وصغير ورقم ورمز.'
      : 'The password needs 8+ characters with upper and lower case, a number and a symbol.';

  const handleInviteSuperAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saName.trim() || !saEmail.trim()) return;
    if (!isInitialPasswordValid(saPassword)) {
      toast.error(weakPasswordMessage);
      return;
    }

    setIsSubmittingSa(true);
    try {
      const res = await apiClient.platform.inviteSuperAdmin({
        name: saName.trim(),
        email: saEmail.trim(),
        role: 'SUPER_ADMIN',
        password: saPassword,
      });

      const done = accountCreatedMessage(res, locale);
      if (done.tone === 'success') toast.success(done.text);
      else toast.warning(done.text);

      setIsSuperAdminModalOpen(false);
      setSaName('');
      setSaEmail('');
      setSaPassword('');
      await onRefresh();
    } catch (err: unknown) {
      toast.error(
        accountCreationErrorMessage(
          err,
          locale,
          locale === 'ar' ? 'فشل إنشاء الحساب' : 'Failed to create account',
        ),
      );
    } finally {
      setIsSubmittingSa(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userName.trim() || !userEmail.trim()) return;
    if (!isInitialPasswordValid(userPassword)) {
      toast.error(weakPasswordMessage);
      return;
    }

    setIsSubmittingUser(true);
    try {
      const res = await apiClient.platform.inviteUser({
        name: userName.trim(),
        email: userEmail.trim(),
        role: userRole,
        tenantId: userTenantId,
        password: userPassword,
      });

      const done = accountCreatedMessage(res, locale);
      if (done.tone === 'success') toast.success(done.text);
      else toast.warning(done.text);

      setIsUserModalOpen(false);
      setUserName('');
      setUserEmail('');
      setUserPassword('');
      await onRefresh();
    } catch (err: unknown) {
      toast.error(
        accountCreationErrorMessage(
          err,
          locale,
          locale === 'ar' ? 'فشل إنشاء الحساب' : 'Failed to create account',
        ),
      );
    } finally {
      setIsSubmittingUser(false);
    }
  };

  const handleRevokeSessions = async (targetUser: PlatformUserItem) => {
    try {
      const res = await apiClient.platform.revokeUserSessions(targetUser.id);
      toast.success(
        locale === 'ar'
          ? `تم إنهاء ${res.revokedCount} جلسة نشطة للمستخدم.`
          : `Revoked ${res.revokedCount} active sessions.`,
      );
      await onRefresh();
    } catch (err: unknown) {
      toast.error(
        (err as Error)?.message ||
          (locale === 'ar' ? 'فشل إنهاء الجلسات' : 'Failed to revoke sessions'),
      );
    }
  };

  const handleToggleSuspension = async (targetUser: PlatformUserItem) => {
    const nextSuspended = !targetUser.isSuspended;
    try {
      await apiClient.platform.updateUserSecurityPolicy(targetUser.id, {
        isSuspended: nextSuspended,
        reason: nextSuspended ? 'Suspended by Platform Governance' : 'Reactivated',
      });

      toast.success(
        nextSuspended
          ? locale === 'ar'
            ? 'تم تجميد حساب المسؤول بنجاح.'
            : 'Super admin suspended.'
          : locale === 'ar'
            ? 'تمت إعادة تفعيل حساب المسؤول.'
            : 'Super admin reactivated.',
      );
      await onRefresh();
    } catch (err: unknown) {
      toast.error(
        (err as Error)?.message ||
          (locale === 'ar' ? 'فشل تعديل حالة الحساب' : 'Failed to toggle account status'),
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Governance Banner */}
      <div className="p-5 rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-amber-500/10 text-amber-400">
            <Crown className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-(--text-main)">
                {locale === 'ar'
                  ? 'حوكمة ملاك المنصة (Platform Governance)'
                  : 'Platform Owner Governance'}
              </h3>
              {isCurrentPlatformOwner && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  {locale === 'ar' ? 'أنت مالك منصة معتمد' : 'You are Platform Owner'}
                </span>
              )}
            </div>
            <p className="text-xs text-(--text-muted) mt-0.5">
              {locale === 'ar'
                ? 'إدارة الحسابات السيادية للمنصة، دعوة مدراء النظام، وتعيين أعضاء الأكاديميات مركزياً.'
                : 'Sovereign platform control: invite super admins, manage delegates, and assign academy users.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
          {isCurrentPlatformOwner && (
            <button
              type="button"
              onClick={() => setIsSuperAdminModalOpen(true)}
              className="flex-1 lg:flex-none flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white shadow-sm transition-all"
            >
              <Shield className="w-3.5 h-3.5" />
              {locale === 'ar' ? 'دعوة مسؤول منصة Super Admin' : 'Invite Super Admin'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsUserModalOpen(true)}
            className="flex-1 lg:flex-none flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shadow-sm transition-all"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {locale === 'ar' ? 'دعوة مستخدم للأكاديمية' : 'Invite Academy User'}
          </button>
        </div>
      </div>

      {/* Super Admins & Owners Table */}
      <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] overflow-hidden">
        <div className="p-4 border-b border-(--border-subtle)">
          <h4 className="text-sm font-bold text-(--text-main) flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-400" />
            {locale === 'ar' ? 'مسؤولو المنصة وملاك النظام' : 'Super Admins & Platform Owners'}
          </h4>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-(--bg-surface-subtle) border-b border-(--border-subtle) text-(--text-muted) font-semibold uppercase">
              <tr>
                <th className="px-4 py-3 text-start">{locale === 'ar' ? 'المسؤول' : 'Admin'}</th>
                <th className="px-4 py-3 text-start">
                  {locale === 'ar' ? 'الرتبة السيادية' : 'Role'}
                </th>
                <th className="px-4 py-3 text-start">{locale === 'ar' ? 'الحالة' : 'Status'}</th>
                <th className="px-4 py-3 text-start">{locale === 'ar' ? 'الجلسات' : 'Sessions'}</th>
                <th className="px-4 py-3 text-end">{locale === 'ar' ? 'الإجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {superAdmins.map((adm) => (
                <tr key={adm.id} className="hover:bg-(--bg-surface-subtle)/50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-bold text-(--text-main)">{adm.name}</div>
                    <div className="text-[11px] font-mono text-(--text-muted)">{adm.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    {adm.isPlatformOwner ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                        <Crown className="w-3 h-3" />
                        {locale === 'ar' ? 'مالك المنصة' : 'Platform Owner'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        <Shield className="w-3 h-3" />
                        {locale === 'ar' ? 'مسؤول منصة' : 'Super Admin'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {adm.isSuspended ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400">
                        {locale === 'ar' ? 'معلق ومجمد' : 'Suspended'}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400">
                        {locale === 'ar' ? 'نشط' : 'Active'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-(--text-muted)">
                    {adm.activeSessionsCount} {locale === 'ar' ? 'أجهزة' : 'devices'}
                  </td>
                  <td className="px-4 py-3 text-end space-x-2 rtl:space-x-reverse">
                    <button
                      type="button"
                      onClick={() => handleRevokeSessions(adm)}
                      className="px-2.5 py-1 rounded-lg border border-(--border-subtle) bg-[var(--bg-card)] hover:bg-(--bg-surface-subtle) text-[11px] text-(--text-muted) hover:text-rose-400 transition-colors"
                      title={locale === 'ar' ? 'إنهاء كافة الجلسات' : 'Revoke sessions'}
                    >
                      <LogOut className="w-3 h-3 inline me-1" />
                      {locale === 'ar' ? 'إنهاء الجلسات' : 'Revoke'}
                    </button>

                    {/* Suspension toggle (only Platform Owner can toggle other admins) */}
                    {isCurrentPlatformOwner && adm.id !== user?.id && (
                      <button
                        type="button"
                        onClick={() => handleToggleSuspension(adm)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          adm.isSuspended
                            ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                            : 'bg-rose-500/20 text-rose-400 hover:bg-rose-500/30'
                        }`}
                      >
                        {adm.isSuspended
                          ? locale === 'ar'
                            ? 'تفعيل'
                            : 'Reactivate'
                          : locale === 'ar'
                            ? 'تجميد'
                            : 'Suspend'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invite Super Admin Modal */}
      {isSuperAdminModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150 overflow-y-auto overscroll-contain"
          onClick={() => setIsSuperAdminModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-(--border-app) bg-[var(--bg-card)] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-(--border-subtle) pb-3">
              <h3 className="text-base font-bold text-(--text-main) flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                {locale === 'ar'
                  ? 'دعوة مسؤول منصة Super Admin جديد'
                  : 'Invite Platform Super Admin'}
              </h3>
              <p className="text-xs text-(--text-muted) mt-0.5">
                {locale === 'ar'
                  ? 'يتم إصدار حساب إداري سيادي مع تفعيل شرط إعادة تعيين كلمة المرور فور الدخول.'
                  : 'Provisions administrative platform credentials with required first-sign-in password change.'}
              </p>
            </div>

            <form onSubmit={handleInviteSuperAdmin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'اسم المسؤول' : 'Full Name'}
                </label>
                <input
                  type="text"
                  required
                  value={saName}
                  onChange={(e) => setSaName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                </label>
                <input
                  type="email"
                  required
                  value={saEmail}
                  onChange={(e) => setSaEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-amber-500"
                />
              </div>

              <InitialPasswordField
                value={saPassword}
                onChange={setSaPassword}
                inputClassName="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-amber-500"
              />

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-400">
                {locale === 'ar'
                  ? 'بموجب السياسة الصارمة، لا يستطيع المسؤول المفوض إزالة مالك المنصة الأصلي أو ترقية نفسه لمالك.'
                  : 'Per sovereign platform policy, delegated super admins cannot remove or self-promote to Platform Owner.'}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-(--border-subtle)">
                <button
                  type="button"
                  onClick={() => setIsSuperAdminModalOpen(false)}
                  disabled={isSubmittingSa}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-[var(--bg-card-hover)] text-(--text-muted)"
                >
                  {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingSa}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-amber-600 hover:bg-amber-500 text-white shadow-sm"
                >
                  {isSubmittingSa
                    ? locale === 'ar'
                      ? 'جاري الإصدار...'
                      : 'Issuing...'
                    : locale === 'ar'
                      ? 'إنشاء الحساب وإرسال البيانات'
                      : 'Create account & e-mail it'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invite User to Academy Modal */}
      {isUserModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150 overflow-y-auto overscroll-contain"
          onClick={() => setIsUserModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-(--border-app) bg-[var(--bg-card)] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-(--border-subtle) pb-3">
              <h3 className="text-base font-bold text-(--text-main) flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-400" />
                {locale === 'ar' ? 'دعوة مستخدم للأكاديمية' : 'Invite Academy Member'}
              </h3>
              <p className="text-xs text-(--text-muted) mt-0.5">
                {locale === 'ar'
                  ? 'إنشاء حساب جديد بدور محدد داخل الأكاديمية، وإرسال بيانات الدخول على إيميله.'
                  : 'Create a new account with a role in the academy and e-mail its sign-in details.'}
              </p>
            </div>

            <form onSubmit={handleInviteUser} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'الأكاديمية المستهدفة' : 'Target Academy'}
                </label>
                <select
                  value={userTenantId}
                  onChange={(e) => setUserTenantId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main)"
                >
                  {academies.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <input
                  type="text"
                  required
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                </label>
                <input
                  type="email"
                  required
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-emerald-500"
                />
              </div>

              <InitialPasswordField
                value={userPassword}
                onChange={setUserPassword}
                inputClassName="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-emerald-500"
              />

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'الدور الوظيفي' : 'Role'}
                </label>
                <select
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value as 'OWNER' | 'MANAGER')}
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main)"
                >
                  <option value="MANAGER">{locale === 'ar' ? 'إداري (MANAGER)' : 'Admin'}</option>
                  <option value="OWNER">{locale === 'ar' ? 'مالك (OWNER)' : 'Owner'}</option>
                </select>
                {/* A coach needs a branch (owner decision 2026-11-29): added from inside the academy. */}
                <p className="text-[11px] text-(--text-muted)">
                  {locale === 'ar'
                    ? 'المدرب بيتضاف من جوه الأكاديمية (فتح الأكاديمية ← الموظفين) عشان يتحدد فرعه.'
                    : 'Coaches are added inside the academy (Open academy → Staff) so their branch is set.'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-(--border-subtle)">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  disabled={isSubmittingUser}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-[var(--bg-card-hover)] text-(--text-muted)"
                >
                  {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingUser}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm"
                >
                  {isSubmittingUser
                    ? locale === 'ar'
                      ? 'جاري الإرسال...'
                      : 'Sending...'
                    : locale === 'ar'
                      ? 'إنشاء الحساب وإرسال البيانات'
                      : 'Create account & e-mail it'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
