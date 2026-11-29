'use client';

import React, { useEffect, useState } from 'react';
import {
  CreatePlatformAcademyRequestSchema,
  DEFAULT_SPORT,
  ErrorCode,
  SPORT_CODES,
  type SaaSPlanItem,
  type SportCode,
} from '@academy/shared';
import { useLocale } from '@/contexts/locale-context';
import { useToast } from '@/components/ui/Toast';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { InitialPasswordField, isInitialPasswordValid } from '@/components/ui/InitialPasswordField';
import { apiClient } from '@/api/client';
import { ApiError } from '@/lib/http/api-error';
import { selectablePlans } from '@/features/platform/plan-options';
import { translateSport } from '@/utils/data-translator';

export interface CreateAcademyModalProps {
  isOpen: boolean;
  plans: SaaSPlanItem[];
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}

interface FormState {
  academyName: string;
  academySlug: string;
  sport: SportCode;
  planCode: string;
  academyPhone: string;
  academyEmail: string;
  address: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  ownerPassword: string;
}

type Field = keyof FormState;

const EMPTY: FormState = {
  academyName: '',
  academySlug: '',
  sport: DEFAULT_SPORT,
  planCode: 'STARTER',
  academyPhone: '',
  academyEmail: '',
  address: '',
  ownerName: '',
  ownerEmail: '',
  ownerPhone: '',
  ownerPassword: '',
};

/** A link from a Latin academy name ("Nile Stars FC" → "nile-stars-fc"); Arabic names leave it to the user. */
export function slugFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

const SELECT_CLASS =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)';
const PASSWORD_INPUT_CLASS =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) py-2.5 ps-3.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)';

/**
 * A new academy with its owner's account, from the platform (owner decision 2026-11-29). The owner's first password is
 * typed or generated here and e-mailed to them, exactly like adding an admin; they change it at first sign-in.
 */
export function CreateAcademyModal({ isOpen, plans, onClose, onCreated }: CreateAcademyModalProps) {
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [saving, setSaving] = useState(false);
  const planOptions = selectablePlans(plans, isAr ? 'ar' : 'en');

  useEffect(() => {
    if (!isOpen) return;
    setForm({
      ...EMPTY,
      planCode: planOptions.some((o) => o.value === 'STARTER')
        ? 'STARTER'
        : (planOptions[0]?.value ?? 'STARTER'),
    });
    setSlugTouched(false);
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset once each time the form opens
  }, [isOpen]);

  const update = (key: Field, value: string) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === 'academyName' && !slugTouched) next.academySlug = slugFromName(value);
      return next;
    });
    setErrors((errs) => (errs[key] ? { ...errs, [key]: undefined } : errs));
  };
  const bind = (key: Field) => ({
    name: key,
    value: form[key],
    error: errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => update(key, e.target.value),
  });

  const messages: Partial<Record<Field, string>> = isAr
    ? {
        academyName: 'اكتبي اسم الأكاديمية (حرفين على الأقل)',
        academySlug: 'حروف إنجليزي صغيرة وأرقام و - بس (مثلاً nile-stars)',
        academyEmail: 'الإيميل مش صحيح',
        ownerName: 'اكتبي اسم المالك (حرفين على الأقل)',
        ownerEmail: 'الإيميل مش صحيح',
        ownerPassword: 'كلمة المرور لازم تكون 8 حروف على الأقل وفيها حرف كبير وصغير ورقم ورمز.',
      }
    : {
        academyName: 'Enter the academy name (2+ characters)',
        academySlug: 'Lowercase letters, digits and dashes only (e.g. nile-stars)',
        academyEmail: 'Invalid e-mail',
        ownerName: "Enter the owner's name (2+ characters)",
        ownerEmail: 'Invalid e-mail',
        ownerPassword:
          'The password needs 8+ characters with upper and lower case, a number and a symbol.',
      };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = CreatePlatformAcademyRequestSchema.safeParse({
      ...form,
      academyPhone: form.academyPhone.trim() || undefined,
      academyEmail: form.academyEmail.trim() || undefined,
      address: form.address.trim() || undefined,
      ownerPhone: form.ownerPhone.trim() || undefined,
    });
    const next: Partial<Record<Field, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as Field;
        next[key] = messages[key] ?? issue.message;
      }
    }
    if (!isInitialPasswordValid(form.ownerPassword)) next.ownerPassword = messages.ownerPassword;
    if (!parsed.success || Object.keys(next).length) {
      setErrors(next);
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.platform.createAcademy(parsed.data);
      if (res.emailDelivered) {
        toast.success(
          isAr
            ? 'اتعملت الأكاديمية، وبيانات دخول المالك اتبعتت على إيميله.'
            : "Academy created; the owner's sign-in details were e-mailed.",
        );
      } else {
        toast.warning(
          isAr
            ? 'اتعملت الأكاديمية، لكن الإيميل ماتبعتش. ابعتي للمالك بيانات الدخول بنفسك.'
            : 'Academy created, but the e-mail could not be sent. Share the sign-in details yourself.',
        );
      }
      await onCreated();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === ErrorCode.EMAIL_ALREADY_EXISTS) {
        setErrors({
          ownerEmail: isAr
            ? 'الإيميل ده عنده حساب بالفعل على المنصة.'
            : 'This e-mail already has an account on the platform.',
        });
      } else if (err instanceof ApiError && err.statusCode === 409) {
        setErrors({
          academySlug: isAr
            ? 'الرابط ده مستخدم لأكاديمية تانية أو لطلب تحت المراجعة، اختاري رابط تاني.'
            : 'This link is used by another academy or a pending application.',
        });
      } else {
        toast.error(
          err instanceof Error && err.message
            ? err.message
            : isAr
              ? 'معرفناش نعمل الأكاديمية'
              : 'Could not create the academy',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isAr ? 'أكاديمية جديدة' : 'New academy'}
      description={
        isAr
          ? 'بيانات الأكاديمية وبيانات المالك. المالك هيوصله إيميل فيه بيانات الدخول.'
          : "The academy's details and its owner's. The owner gets the sign-in details by e-mail."
      }
      size="lg"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
        <fieldset className="space-y-4">
          <legend className="mb-3 text-sm font-bold text-(--text-main)">
            {isAr ? 'بيانات الأكاديمية' : 'Academy'}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label={isAr ? 'اسم الأكاديمية' : 'Academy name'} {...bind('academyName')} />
            <Input
              label={isAr ? 'رابط الأكاديمية' : 'Academy link'}
              dir="ltr"
              placeholder="nile-stars"
              helperText={isAr ? 'حروف إنجليزي صغيرة وأرقام و -' : 'Lowercase letters, digits, -'}
              {...bind('academySlug')}
              onChange={(e) => {
                setSlugTouched(true);
                update('academySlug', e.target.value.toLowerCase());
              }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="new-academy-sport"
                className="block text-xs font-bold text-(--text-main)"
              >
                {isAr ? 'الرياضة الأساسية' : 'Main sport'}
              </label>
              <select
                id="new-academy-sport"
                name="sport"
                value={form.sport}
                onChange={(e) => update('sport', e.target.value)}
                className={SELECT_CLASS}
              >
                {SPORT_CODES.map((code) => (
                  <option key={code} value={code}>
                    {translateSport(code, isAr ? 'ar' : 'en')}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="new-academy-plan"
                className="block text-xs font-bold text-(--text-main)"
              >
                {isAr ? 'خطة الاشتراك' : 'Plan'}
              </label>
              <select
                id="new-academy-plan"
                name="planCode"
                value={form.planCode}
                onChange={(e) => update('planCode', e.target.value)}
                className={SELECT_CLASS}
              >
                {planOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="tel"
              dir="ltr"
              label={isAr ? 'تليفون الأكاديمية (اختياري)' : 'Academy phone (optional)'}
              placeholder="01XXXXXXXXX"
              {...bind('academyPhone')}
            />
            <Input
              type="email"
              dir="ltr"
              label={isAr ? 'إيميل الأكاديمية (اختياري)' : 'Academy e-mail (optional)'}
              {...bind('academyEmail')}
            />
          </div>
          <Input label={isAr ? 'العنوان (اختياري)' : 'Address (optional)'} {...bind('address')} />
        </fieldset>

        <fieldset className="space-y-4 border-t border-(--border-subtle) pt-5">
          <legend className="mb-3 text-sm font-bold text-(--text-main)">
            {isAr ? 'بيانات المالك' : 'Owner'}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label={isAr ? 'اسم المالك' : "Owner's name"} {...bind('ownerName')} />
            <Input
              type="email"
              dir="ltr"
              label={isAr ? 'إيميل المالك' : "Owner's e-mail"}
              {...bind('ownerEmail')}
            />
          </div>
          <Input
            type="tel"
            dir="ltr"
            label={isAr ? 'تليفون المالك (اختياري)' : "Owner's phone (optional)"}
            placeholder="01XXXXXXXXX"
            {...bind('ownerPhone')}
          />
          <div>
            <InitialPasswordField
              value={form.ownerPassword}
              onChange={(v) => update('ownerPassword', v)}
              inputClassName={PASSWORD_INPUT_CLASS}
              labelClassName="block text-xs font-bold text-(--text-main)"
            />
            {errors.ownerPassword && (
              <p className="mt-1 text-xs text-rose-500">{errors.ownerPassword}</p>
            )}
          </div>
        </fieldset>

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-(--border-subtle)">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            {isAr ? 'إلغاء' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" isLoading={saving}>
            {isAr ? 'إنشاء الأكاديمية' : 'Create academy'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
