'use client';

import React, { useEffect, useState } from 'react';
import { useLocale } from '@/contexts/locale-context';
import apiClient from '@/api/client';
import { useToast } from '../ui/Toast';
import { Select } from '../ui/Select';
import {
  Inbox,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Clock,
  User,
  Phone,
  Mail,
  MapPin,
  Search,
  Filter,
  Gift,
  Tag,
} from 'lucide-react';
import { offerText } from '@/features/announcements/offer-text';
import type { AcademyApplicationItem, SaaSPlanItem } from '@academy/shared';
import { AcademyMark } from '@/features/branding/components/AcademyMark';
import { initialPlanFor, selectablePlans } from '@/features/platform/plan-options';
import { governorateLabel } from '@/features/auth/egypt-governorates';

interface ApplicationsTabProps {
  applications: AcademyApplicationItem[];
  /** Every SaaS plan; the approval offers the active ones (owner decision 2026-11-29). */
  plans: SaaSPlanItem[];
  onRefresh: () => Promise<void>;
  isLoading: boolean;
}

export function ApplicationsTab({
  applications,
  plans,
  onRefresh,
  isLoading: _isLoading,
}: ApplicationsTabProps) {
  const { locale } = useLocale();
  const { toast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [reviewingApp, setReviewingApp] = useState<AcademyApplicationItem | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUESTED'>(
    'APPROVED',
  );
  const [initialPlanCode, setInitialPlanCode] = useState<string>('PRO');
  const [reviewNotes, setReviewNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredApplications = applications.filter((app) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      app.academyName.toLowerCase().includes(q) ||
      app.academySlug.toLowerCase().includes(q) ||
      (app.applicantName && app.applicantName.toLowerCase().includes(q)) ||
      app.contactEmail.toLowerCase().includes(q) ||
      (app.city &&
        (app.city.toLowerCase().includes(q) || governorateLabel(app.city, 'ar').includes(q)));

    const matchesStatus = statusFilter === 'ALL' || app.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // Another platform admin reviewed the application open in the form (the list reloads live, owner decision
  // 2026-11-29): close the form and say who did it, instead of deciding on an old copy.
  useEffect(() => {
    // While this admin's own decision is being saved, the change is theirs.
    if (!reviewingApp || isSubmitting) return;
    const latest = applications.find((a) => a.id === reviewingApp.id);
    if (!latest || latest.updatedAt === reviewingApp.updatedAt) return;
    setReviewingApp(null);
    toast.info(
      locale === 'ar'
        ? `${latest.reviewedByName ?? 'مشرف تاني'} راجع طلب «${latest.academyName}» دلوقتي.`
        : `${latest.reviewedByName ?? 'Another admin'} just reviewed "${latest.academyName}".`,
    );
  }, [applications, reviewingApp, isSubmitting, locale, toast]);

  const handleOpenReview = (app: AcademyApplicationItem) => {
    setReviewingApp(app);
    setReviewStatus('APPROVED');
    setInitialPlanCode(initialPlanFor(plans, app.requestedPlanCode));
    setReviewNotes('');
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingApp) return;

    setIsSubmitting(true);
    try {
      await apiClient.platform.reviewAcademyApplication(reviewingApp.id, {
        status: reviewStatus,
        initialPlanCode: initialPlanCode,
        reviewNotes: reviewNotes.trim() || undefined,
      });

      toast.success(
        reviewStatus === 'APPROVED'
          ? locale === 'ar'
            ? 'تم اعتماد الأكاديمية بنجاح وتفعيل بيئة العمل الخاصة بها.'
            : 'Academy application approved and provisioned successfully.'
          : locale === 'ar'
            ? 'تم تحديث حالة الطلب وإرسال الإشعار لمقدم الطلب.'
            : 'Application status updated and applicant notified.',
      );

      setReviewingApp(null);
      await onRefresh();
    } catch (err: unknown) {
      toast.error(
        (err as Error)?.message ||
          (locale === 'ar' ? 'فشل تحديث حالة الطلب' : 'Failed to update application'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PENDING_REVIEW':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Clock className="w-3 h-3" />
            {locale === 'ar' ? 'قيد المراجعة' : 'Pending Review'}
          </span>
        );
      case 'APPROVED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <CheckCircle2 className="w-3 h-3" />
            {locale === 'ar' ? 'معتمد ومُفعل' : 'Approved'}
          </span>
        );
      case 'REJECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30">
            <XCircle className="w-3 h-3" />
            {locale === 'ar' ? 'مرفوض' : 'Rejected'}
          </span>
        );
      case 'MORE_INFO_REQUESTED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/15 text-blue-400 border border-blue-500/30">
            <HelpCircle className="w-3 h-3" />
            {locale === 'ar' ? 'مطلوب معلومات إضافية' : 'More Info Requested'}
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 inset-s-3 text-(--text-muted)" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              locale === 'ar'
                ? 'بحث باسم الأكاديمية، مقدم الطلب، أو البريد...'
                : 'Search academy name, applicant, or email...'
            }
            className="w-full ps-9 pe-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-(--border-subtle) text-sm text-(--text-main) focus:outline-none focus:border-emerald-500 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-4 h-4 text-(--text-muted) shrink-0" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-(--border-subtle) text-xs font-medium text-(--text-main) focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">{locale === 'ar' ? 'جميع الحالات' : 'All Statuses'}</option>
            <option value="PENDING_REVIEW">
              {locale === 'ar' ? 'قيد المراجعة' : 'Pending Review'}
            </option>
            <option value="APPROVED">{locale === 'ar' ? 'المعتمدة' : 'Approved'}</option>
            <option value="REJECTED">{locale === 'ar' ? 'المرفوضة' : 'Rejected'}</option>
            <option value="MORE_INFO_REQUESTED">
              {locale === 'ar' ? 'مطلوب معلومات' : 'More Info'}
            </option>
          </select>
        </div>
      </div>

      {/* Applications Cards / Table */}
      {filteredApplications.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)]">
          <Inbox className="w-10 h-10 mx-auto text-(--text-muted) opacity-50 mb-3" />
          <h4 className="text-sm font-bold text-(--text-main)">
            {locale === 'ar' ? 'لا توجد طلبات انضمام' : 'No applications found'}
          </h4>
          <p className="text-xs text-(--text-muted) mt-1">
            {locale === 'ar'
              ? 'تظهر هنا جميع طلبات إنشاء الأكاديميات الواردة من الصفحة العامة للمراجعة والاعتماد.'
              : 'Academy registration requests submitted via the public landing page appear here.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredApplications.map((app) => (
            <div
              key={app.id}
              className="p-5 rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] shadow-sm hover:border-(--border-app) transition-all space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-(--border-subtle) pb-3">
                <div className="flex items-center gap-3">
                  <AcademyMark name={app.academyName} logoUrl={app.logoUrl} size="md" />
                  <div>
                    <h3 className="text-sm font-bold text-(--text-main) flex items-center gap-2">
                      {app.academyName}
                      <span className="text-xs font-mono font-normal text-(--text-muted)">
                        ({app.academySlug})
                      </span>
                    </h3>
                    <div className="flex items-center gap-3 text-xs text-(--text-muted) mt-0.5">
                      <span className="flex items-center gap-1">
                        <User className="w-3.5 h-3.5" /> {app.applicantName}
                      </span>
                      {app.city && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {governorateLabel(app.city, locale)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {getStatusBadge(app.status)}
                  {app.status !== 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => handleOpenReview(app)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-all"
                    >
                      {app.status === 'REJECTED'
                        ? locale === 'ar'
                          ? 'إعادة النظر والاعتماد'
                          : 'Reconsider Application'
                        : app.status === 'MORE_INFO_REQUESTED'
                          ? locale === 'ar'
                            ? 'مراجعة التحديث'
                            : 'Review Update'
                          : locale === 'ar'
                            ? 'مراجعة واعتماد'
                            : 'Review & Decide'}
                    </button>
                  )}
                </div>
              </div>

              {/* Details grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="flex items-center gap-2 text-(--text-muted)">
                  <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{app.contactEmail}</span>
                </div>
                <div className="flex items-center gap-2 text-(--text-muted)">
                  <Phone className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <bdi dir="ltr">{app.contactPhone || '-'}</bdi>
                </div>
                <div className="flex items-center gap-2 text-(--text-muted)">
                  <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    {new Date(app.createdAt).toLocaleDateString(
                      locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US',
                      { dateStyle: 'medium' },
                    )}
                  </span>
                </div>
              </div>

              {app.requestedPlanCode && (
                <p className="flex items-center gap-2 text-xs font-bold text-(--accent-primary)">
                  <Tag className="h-4 w-4 shrink-0" />
                  {locale === 'ar' ? 'الباقة اللي اختارها: ' : 'Chosen plan: '}
                  {plans.find((p) => p.code === app.requestedPlanCode)?.name ??
                    app.requestedPlanCode}
                </p>
              )}

              {app.offer && (
                <p className="flex items-center gap-2 text-xs font-bold text-emerald-600">
                  <Gift className="h-4 w-4 shrink-0" />
                  {locale === 'ar' ? 'سجّل في عرض: ' : 'Registered with the offer: '}
                  {offerText(app.offer, locale === 'ar')}
                  {app.offerTitle && ` (${app.offerTitle})`}
                </p>
              )}

              {app.notes && (
                <div className="p-3 rounded-xl bg-(--bg-surface-subtle) text-xs text-(--text-muted)">
                  <span className="font-semibold text-(--text-main) block mb-0.5">
                    {locale === 'ar' ? 'ملاحظات مقدم الطلب:' : 'Applicant Notes:'}
                  </span>
                  {app.notes}
                </div>
              )}

              {app.reviewedByName && app.reviewedAt && (
                <p className="text-xs text-(--text-muted)">
                  {locale === 'ar' ? 'راجعه: ' : 'Reviewed by: '}
                  <bdi className="font-semibold text-(--text-main)">{app.reviewedByName}</bdi>
                  {locale === 'ar' ? '، ' : ', '}
                  <bdi>
                    {new Date(app.reviewedAt).toLocaleString(
                      locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB',
                      {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        numberingSystem: 'latn',
                      },
                    )}
                  </bdi>
                </p>
              )}

              {app.reviewNotes && (
                <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-400">
                  <span className="font-semibold block mb-0.5">
                    {locale === 'ar' ? 'ملاحظات المراجعة والقرار:' : 'Review Notes:'}
                  </span>
                  {app.reviewNotes}
                </div>
              )}

              {app.applicantReply && <ApplicantReply app={app} locale={locale} />}
            </div>
          ))}
        </div>
      )}

      {/* Review Modal */}
      {reviewingApp && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150 overflow-y-auto overscroll-contain"
          onClick={() => setReviewingApp(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-(--border-app) bg-[var(--bg-card)] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-(--border-subtle) pb-3">
              <h3 className="text-base font-bold text-(--text-main)">
                {locale === 'ar' ? 'مراجعة طلب تأسيس أكاديمية' : 'Review Academy Application'}
              </h3>
              <p className="text-xs text-(--text-muted) mt-0.5">
                {reviewingApp.academyName} ({reviewingApp.academySlug})
              </p>
            </div>

            {reviewingApp.applicantReply && <ApplicantReply app={reviewingApp} locale={locale} />}

            <form onSubmit={handleSubmitReview} className="space-y-4">
              {/* Decision radio */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar' ? 'القرار الإداري' : 'Administrative Decision'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewStatus('APPROVED')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                      reviewStatus === 'APPROVED'
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                        : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-muted)'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {locale === 'ar' ? 'اعتماد وإنشاء' : 'Approve'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setReviewStatus('MORE_INFO_REQUESTED')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                      reviewStatus === 'MORE_INFO_REQUESTED'
                        ? 'border-blue-500 bg-blue-500/15 text-blue-400'
                        : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-muted)'
                    }`}
                  >
                    <HelpCircle className="w-4 h-4" />
                    {locale === 'ar' ? 'طلب تفاصيل' : 'Need Info'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setReviewStatus('REJECTED')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                      reviewStatus === 'REJECTED'
                        ? 'border-rose-500 bg-rose-500/15 text-rose-400'
                        : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-muted)'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    {locale === 'ar' ? 'رفض الطلب' : 'Reject'}
                  </button>
                </div>
              </div>

              {/* Initial plan selection if APPROVED */}
              {reviewStatus === 'APPROVED' && (
                <div className="space-y-1.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  <label className="text-xs font-semibold text-emerald-400">
                    {locale === 'ar' ? 'الباقة الابتدائية المعتمدة' : 'Assigned Initial SaaS Plan'}
                  </label>
                  <Select
                    value={initialPlanCode}
                    onChange={(val) => setInitialPlanCode(val)}
                    options={selectablePlans(plans, locale === 'ar' ? 'ar' : 'en')}
                    aria-label={
                      locale === 'ar' ? 'الباقة الابتدائية المعتمدة' : 'Assigned Initial SaaS Plan'
                    }
                  />
                  <p className="text-[11px] text-(--text-sub) pt-1">
                    {locale === 'ar'
                      ? 'عند الاعتماد، سيتم إنشاء المستأجر وحساب المالك والفرع الرئيسي تلقائياً.'
                      : 'Upon approval, tenant workspace, owner account, and main branch are automatically provisioned.'}
                  </p>
                </div>
              )}

              {/* Review notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-(--text-main)">
                  {locale === 'ar'
                    ? 'ملاحظات المراجعة (تُرسل لمقدم الطلب)'
                    : 'Decision Notes (sent to applicant)'}
                </label>
                <textarea
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder={
                    locale === 'ar'
                      ? 'أدخل أي ملاحظات أو توجيهات لمقدم الطلب...'
                      : 'Enter optional guidance or rationale for the applicant...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-xs text-(--text-main) focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-(--border-subtle)">
                <button
                  type="button"
                  onClick={() => setReviewingApp(null)}
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-[var(--bg-card-hover)] text-(--text-muted)"
                >
                  {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm"
                >
                  {isSubmitting
                    ? locale === 'ar'
                      ? 'جاري الحفظ والإنشاء...'
                      : 'Processing...'
                    : locale === 'ar'
                      ? 'حفظ القرار وتطبيقه'
                      : 'Apply Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/** The applicant's latest answer to a "more details" request (sent from the e-mailed reply link). */
function ApplicantReply({ app, locale }: { app: AcademyApplicationItem; locale: string }) {
  const isAr = locale === 'ar';
  return (
    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-(--text-main)">
      <span className="font-semibold block mb-0.5 text-emerald-600 dark:text-emerald-400">
        {isAr ? 'رد مقدّم الطلب' : "Applicant's reply"}
        {app.applicantRepliedAt && (
          <span className="font-normal text-(--text-muted)">
            {' · '}
            {new Date(app.applicantRepliedAt).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </span>
        )}
      </span>
      <span className="whitespace-pre-line">{app.applicantReply}</span>
    </div>
  );
}
