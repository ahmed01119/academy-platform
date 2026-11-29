'use client';

import React, { useEffect, useState } from 'react';
import {
  CreateSaaSPlanRequestSchema,
  UpdateSaaSPlanRequestSchema,
  type SaaSPlanItem,
} from '@academy/shared';
import { useLocale } from '@/contexts/locale-context';
import { useToast } from '@/components/ui/Toast';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/api/client';
import { ApiError } from '@/lib/http/api-error';

export interface SaaSPlanFormModalProps {
  /** `null` adds a new plan; a plan edits it. The modal is shown while `isOpen`. */
  plan: SaaSPlanItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

interface FormState {
  code: string;
  name: string;
  description: string;
  priceMonthly: string;
  priceYearly: string;
  maxBranches: string;
  maxPlayers: string;
  maxCoaches: string;
  isActive: boolean;
}

const EMPTY: FormState = {
  code: '',
  name: '',
  description: '',
  priceMonthly: '',
  priceYearly: '',
  maxBranches: '1',
  maxPlayers: '50',
  maxCoaches: '5',
  isActive: true,
};

function fromPlan(plan: SaaSPlanItem): FormState {
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description ?? '',
    priceMonthly: String(plan.priceMonthly),
    priceYearly: String(plan.priceYearly),
    maxBranches: String(plan.maxBranches),
    maxPlayers: String(plan.maxPlayers),
    maxCoaches: String(plan.maxCoaches),
    isActive: plan.isActive,
  };
}

/** Empty text stays empty (so validation reports it) instead of becoming 0. */
const num = (v: string) => (v.trim() === '' ? Number.NaN : Number(v));

/**
 * Form to add or edit a SaaS plan (owner decision 2026-11-29: a real form, not a browser prompt). A plan is never
 * deleted: unticking "active" hides it from new academies while academies already on it keep it.
 */
export function SaaSPlanFormModal({ plan, isOpen, onClose, onSaved }: SaaSPlanFormModalProps) {
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { toast } = useToast();
  const isEdit = plan !== null;
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm(plan ? fromPlan(plan) : EMPTY);
      setErrors({});
    }
  }, [isOpen, plan]);

  /** Changing a field clears its error message. */
  const update = (key: keyof FormState, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((errs) => (errs[key] ? { ...errs, [key]: undefined } : errs));
  };

  const set =
    (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      update(key, e.target.value);

  const messages: Record<string, string> = isAr
    ? {
        code: 'حروف إنجليزي كابيتال وأرقام و _ بس، ويبدأ بحرف (مثلاً SCHOOL)',
        name: 'اكتب اسم من حرفين على الأقل',
        description: 'الوصف طويل (300 حرف بالكتير)',
        priceMonthly: 'اكتب سعر صحيح (صفر أو أكتر)',
        priceYearly: 'اكتب سعر صحيح (صفر أو أكتر)',
        maxBranches: 'رقم صحيح من 1 وطالع',
        maxPlayers: 'رقم صحيح من 1 وطالع',
        maxCoaches: 'رقم صحيح من 1 وطالع',
      }
    : {
        code: 'Capital letters, digits and _ only, starting with a letter (e.g. SCHOOL)',
        name: 'At least 2 characters',
        description: 'Too long (300 characters max)',
        priceMonthly: 'Enter a valid price (0 or more)',
        priceYearly: 'Enter a valid price (0 or more)',
        maxBranches: 'A whole number from 1',
        maxPlayers: 'A whole number from 1',
        maxCoaches: 'A whole number from 1',
      };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const values = {
      name: form.name,
      description: form.description.trim() || undefined,
      priceMonthly: num(form.priceMonthly),
      priceYearly: num(form.priceYearly),
      maxBranches: num(form.maxBranches),
      maxPlayers: num(form.maxPlayers),
      maxCoaches: num(form.maxCoaches),
    };
    const parsed = isEdit
      ? UpdateSaaSPlanRequestSchema.required({
          name: true,
          priceMonthly: true,
          priceYearly: true,
          maxBranches: true,
          maxPlayers: true,
          maxCoaches: true,
        }).safeParse({ ...values, isActive: form.isActive })
      : CreateSaaSPlanRequestSchema.safeParse({ ...values, code: form.code });

    if (!parsed.success) {
      const next: Partial<Record<keyof FormState, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FormState;
        next[key] = messages[key] ?? issue.message;
      }
      setErrors(next);
      return;
    }
    // Limits are whole numbers (the update schema does not say so).
    const notWhole = (['maxBranches', 'maxPlayers', 'maxCoaches'] as const).filter(
      (k) => !Number.isInteger(values[k]),
    );
    if (notWhole.length) {
      setErrors(Object.fromEntries(notWhole.map((k) => [k, messages[k]])));
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      if (isEdit) {
        await apiClient.platform.updateSaaSPlan(plan.code, parsed.data);
        toast.success(isAr ? 'اتحفظت الخطة' : 'Plan saved');
      } else {
        await apiClient.platform.createSaaSPlan(
          parsed.data as Parameters<typeof apiClient.platform.createSaaSPlan>[0],
        );
        toast.success(isAr ? 'اتضافت الخطة' : 'Plan added');
      }
      await onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        setErrors({
          code: isAr ? 'فيه خطة تانية بنفس الكود، اختاري كود تاني' : 'Another plan has this code',
        });
        return;
      }
      toast.error(
        err instanceof Error && err.message
          ? err.message
          : isAr
            ? 'معرفناش نحفظ الخطة'
            : 'Could not save the plan',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? (isAr ? 'تعديل الخطة' : 'Edit plan') : isAr ? 'خطة جديدة' : 'New plan'}
      description={isEdit ? plan.name : undefined}
      size="lg"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            name="code"
            label={isAr ? 'كود الخطة' : 'Plan code'}
            value={form.code}
            onChange={(e) => update('code', e.target.value.toUpperCase())}
            disabled={isEdit}
            dir="ltr"
            placeholder="SCHOOL"
            helperText={
              isEdit
                ? isAr
                  ? 'الكود مبيتغيرش بعد الإضافة'
                  : 'The code cannot change once added'
                : undefined
            }
            error={errors.code}
          />
          <Input
            name="name"
            label={isAr ? 'اسم الخطة' : 'Plan name'}
            value={form.name}
            onChange={set('name')}
            error={errors.name}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="plan-description" className="block text-xs font-bold text-(--text-main)">
            {isAr ? 'وصف قصير (اختياري)' : 'Short description (optional)'}
          </label>
          <textarea
            id="plan-description"
            name="description"
            rows={2}
            value={form.description}
            onChange={set('description')}
            className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)"
          />
          {errors.description && <p className="text-xs text-rose-500">{errors.description}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            name="priceMonthly"
            type="number"
            min={0}
            inputMode="decimal"
            label={isAr ? 'السعر الشهري (ج.م)' : 'Monthly price (EGP)'}
            value={form.priceMonthly}
            onChange={set('priceMonthly')}
            error={errors.priceMonthly}
          />
          <Input
            name="priceYearly"
            type="number"
            min={0}
            inputMode="decimal"
            label={isAr ? 'السعر السنوي (ج.م)' : 'Yearly price (EGP)'}
            value={form.priceYearly}
            onChange={set('priceYearly')}
            error={errors.priceYearly}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            name="maxBranches"
            type="number"
            min={1}
            inputMode="numeric"
            label={isAr ? 'أقصى عدد فروع' : 'Max branches'}
            value={form.maxBranches}
            onChange={set('maxBranches')}
            error={errors.maxBranches}
          />
          <Input
            name="maxPlayers"
            type="number"
            min={1}
            inputMode="numeric"
            label={isAr ? 'أقصى عدد لاعبين' : 'Max players'}
            value={form.maxPlayers}
            onChange={set('maxPlayers')}
            error={errors.maxPlayers}
          />
          <Input
            name="maxCoaches"
            type="number"
            min={1}
            inputMode="numeric"
            label={isAr ? 'أقصى عدد مدربين' : 'Max coaches'}
            value={form.maxCoaches}
            onChange={set('maxCoaches')}
            error={errors.maxCoaches}
          />
        </div>

        {isEdit && (
          <label className="flex items-start gap-2.5 rounded-xl border border-(--border-subtle) p-3 cursor-pointer">
            <input
              type="checkbox"
              name="isActive"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="mt-0.5 h-4 w-4 accent-(--accent-primary)"
            />
            <span className="text-sm text-(--text-main)">
              {isAr ? 'الخطة مفعّلة' : 'Plan is active'}
              <span className="block text-xs text-(--text-muted)">
                {isAr
                  ? 'لو شلتي العلامة، الخطة مش هتظهر للأكاديميات الجديدة، والأكاديميات اللي عليها هتفضل زي ما هي.'
                  : 'When off, new academies cannot pick it; academies already on it keep it.'}
              </span>
            </span>
          </label>
        )}

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-(--border-subtle)">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            {isAr ? 'إلغاء' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" isLoading={saving}>
            {isEdit ? (isAr ? 'حفظ التعديل' : 'Save changes') : isAr ? 'إضافة الخطة' : 'Add plan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
