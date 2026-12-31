'use client';

import React, { useState } from 'react';
import {
  CreatePlatformAnnouncementRequestSchema,
  type PlatformAnnouncementItem,
} from '@academy/shared';
import { apiClient } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useLocale } from '@/contexts/locale-context';
import {
  EMPTY_FORM,
  fromAnnouncement,
  localDateTime,
  toRequest,
  type AnnouncementForm,
} from '@/features/announcements/announcement-form';
import { AnnouncementBanner } from '@/features/announcements/components/AnnouncementBanner';
import { getErrorMessage } from '@/lib/http/api-error';

const SELECT =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-2.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)';
const LABEL = 'mb-1.5 block text-xs font-bold text-(--text-main)';

const PERIODS = [
  { days: 7, ar: 'أسبوع', en: 'A week' },
  { days: 14, ar: 'أسبوعين', en: 'Two weeks' },
  { days: 30, ar: 'شهر', en: 'A month' },
];

/** Writes or edits an announcement, with the result shown as readers will see it. Mounted while it is open. */
export function AnnouncementFormModal({
  announcement,
  onClose,
  onSaved,
}: {
  /** Null writes a new one. */
  announcement: PlatformAnnouncementItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { toast } = useToast();
  const [form, setForm] = useState<AnnouncementForm>(() =>
    announcement ? fromAnnouncement(announcement) : EMPTY_FORM(),
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const update = <K extends keyof AnnouncementForm>(key: K, value: AnnouncementForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const { request, problem } = toRequest(form);
  const parsed = request ? CreatePlatformAnnouncementRequestSchema.safeParse(request) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return setError(isAr ? problem.ar : problem.en);
    if (!parsed?.success) {
      return setError(isAr ? 'راجع البيانات المكتوبة' : 'Check what you typed');
    }
    setError(null);
    setIsSaving(true);
    try {
      if (announcement) {
        await apiClient.platform.updateAnnouncement(announcement.id, {
          ...parsed.data,
          isActive: announcement.isActive,
        });
      } else await apiClient.platform.createAnnouncement(parsed.data);
      toast.success(isAr ? 'الإعلان اتحفظ' : 'Announcement saved');
      onSaved();
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, isAr ? 'تعذر حفظ الإعلان' : 'Could not save the announcement'));
      setIsSaving(false);
    }
  };

  const checkbox = (key: 'showOnLanding' | 'showInApp' | 'hasOffer', label: string) => (
    <label className="flex items-center gap-2 text-xs font-semibold text-(--text-main)">
      <input
        type="checkbox"
        checked={form[key]}
        onChange={(e) => update(key, e.target.checked)}
        className="h-4 w-4 accent-(--accent-primary)"
      />
      {label}
    </label>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={
        announcement ? (isAr ? 'تعديل الإعلان' : 'Edit') : isAr ? 'إعلان جديد' : 'New announcement'
      }
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4" noValidate>
        <Input
          name="title"
          label={isAr ? 'العنوان' : 'Title'}
          value={form.title}
          maxLength={120}
          onChange={(e) => update('title', e.target.value)}
        />
        <div>
          <label htmlFor="announcement-message" className={LABEL}>
            {isAr ? 'النص' : 'Text'}
          </label>
          <textarea
            id="announcement-message"
            rows={3}
            maxLength={1000}
            value={form.message}
            onChange={(e) => update('message', e.target.value)}
            className={SELECT}
          />
        </div>

        <div className="flex flex-wrap gap-4">
          {checkbox('showOnLanding', isAr ? 'يظهر في الصفحة الرئيسية' : 'On the landing page')}
          {checkbox('showInApp', isAr ? 'يظهر للمستخدمين جوه المنصة' : 'Inside the app')}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="announcement-type" className={LABEL}>
              {isAr ? 'الشكل' : 'Kind'}
            </label>
            <select
              id="announcement-type"
              value={form.type}
              onChange={(e) => update('type', e.target.value as AnnouncementForm['type'])}
              className={SELECT}
            >
              <option value="INFO">{isAr ? 'خبر أو عرض' : 'News or offer'}</option>
              <option value="WARNING">{isAr ? 'تنبيه' : 'Warning'}</option>
              <option value="MAINTENANCE">{isAr ? 'صيانة' : 'Maintenance'}</option>
              <option value="CRITICAL">{isAr ? 'عاجل' : 'Urgent'}</option>
            </select>
          </div>
          {form.showInApp && (
            <div>
              <label htmlFor="announcement-target" className={LABEL}>
                {isAr ? 'لمين جوه المنصة' : 'For whom in the app'}
              </label>
              <select
                id="announcement-target"
                value={form.targetRole}
                onChange={(e) =>
                  update('targetRole', e.target.value as AnnouncementForm['targetRole'])
                }
                className={SELECT}
              >
                <option value="ALL">{isAr ? 'الكل' : 'Everyone'}</option>
                <option value="ACADEMY_ADMIN">
                  {isAr ? 'أصحاب الأكاديميات والإداريين' : 'Academy owners and admins'}
                </option>
                <option value="COACH">{isAr ? 'المدربين' : 'Coaches'}</option>
                <option value="GUARDIAN">{isAr ? 'أولياء الأمور' : 'Guardians'}</option>
              </select>
            </div>
          )}
          <Input
            type="datetime-local"
            name="startsAt"
            label={isAr ? 'يبدأ' : 'Starts'}
            value={form.startsAt}
            onChange={(e) => update('startsAt', e.target.value)}
          />
          <div>
            <Input
              type="datetime-local"
              name="endsAt"
              label={isAr ? 'ينتهي' : 'Ends'}
              value={form.endsAt}
              onChange={(e) => update('endsAt', e.target.value)}
            />
            <div className="mt-1.5 flex gap-3 text-[11px] font-semibold text-(--accent-primary)">
              {PERIODS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => {
                    const start = form.startsAt ? new Date(form.startsAt) : new Date();
                    start.setDate(start.getDate() + p.days);
                    update('endsAt', localDateTime(start));
                  }}
                >
                  {isAr ? p.ar : p.en}
                </button>
              ))}
            </div>
          </div>
          <Input
            name="buttonLabel"
            label={isAr ? 'كلمة الزرار (اختياري)' : 'Button text (optional)'}
            value={form.buttonLabel}
            maxLength={40}
            placeholder={isAr ? 'سجّل دلوقتي' : 'Register now'}
            onChange={(e) => update('buttonLabel', e.target.value)}
          />
          <Input
            name="buttonUrl"
            label={isAr ? 'بيفتح' : 'It opens'}
            value={form.buttonUrl}
            dir="ltr"
            placeholder="/register"
            onChange={(e) => update('buttonUrl', e.target.value)}
          />
        </div>

        <fieldset className="space-y-3 rounded-xl border border-(--border-subtle) p-4">
          {checkbox(
            'hasOffer',
            isAr
              ? 'عرض لأي أكاديمية تسجل في الفترة دي'
              : 'An offer for academies that register now',
          )}
          {form.hasOffer && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  name="freeMonths"
                  inputMode="numeric"
                  label={isAr ? 'شهور مجانية' : 'Free months'}
                  value={form.freeMonths}
                  onChange={(e) => update('freeMonths', e.target.value)}
                />
                <Input
                  name="discountPercent"
                  inputMode="numeric"
                  label={isAr ? 'خصم %' : 'Discount %'}
                  value={form.discountPercent}
                  onChange={(e) => update('discountPercent', e.target.value)}
                />
                <Input
                  name="discountMonths"
                  inputMode="numeric"
                  label={isAr ? 'الخصم لكام شهر' : 'Discount for (months)'}
                  value={form.discountMonths}
                  onChange={(e) => update('discountMonths', e.target.value)}
                />
              </div>
              <p className="text-[11px] text-(--text-muted)">
                {isAr
                  ? 'العرض بيتسجل على طلب الأكاديمية يوم ما تسجل، وبيتطبق لوحده لما توافق على الطلب، حتى لو العرض خلص.'
                  : 'The offer is kept with the application on the day it is sent, and given on approval even if it has ended.'}
              </p>
            </>
          )}
        </fieldset>

        {parsed?.success && (
          <div>
            <p className={LABEL}>{isAr ? 'هيظهر كده' : 'It will look like this'}</p>
            <AnnouncementBanner item={{ ...parsed.data, endsAt: parsed.data.endsAt }} isAr={isAr} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs font-semibold text-rose-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSaving}>
            {isAr ? 'رجوع' : 'Back'}
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
            {isAr ? 'احفظ' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
