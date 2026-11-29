'use client';

import React from 'react';
import { useLocale } from '@/contexts/locale-context';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { PlatformAcademyItem, SaaSPlanItem } from '@academy/shared';
import { selectablePlans } from '@/features/platform/plan-options';

export interface ChangePlanModalProps {
  academy: PlatformAcademyItem | null;
  /** Every SaaS plan; the active ones (and the academy's current one) are offered. */
  plans: SaaSPlanItem[];
  selectedPlanCode: string;
  onPlanCodeChange: (code: string) => void;
  onSave: () => Promise<void> | void;
  onClose: () => void;
  isLoading?: boolean;
}

export function ChangePlanModal({
  academy,
  plans,
  selectedPlanCode,
  onPlanCodeChange,
  onSave,
  onClose,
  isLoading = false,
}: ChangePlanModalProps) {
  const { t, locale } = useLocale();
  const isAr = locale === 'ar';

  if (!academy) return null;

  return (
    <Modal
      isOpen={Boolean(academy)}
      onClose={onClose}
      title={isAr ? 'تعديل باقة الأكاديمية' : 'Change Academy Plan'}
      description={`${academy.name} (${academy.slug})`}
      size="md"
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="academy-plan" className="text-xs font-semibold text-(--text-main)">
            {isAr ? 'خطة الاشتراك' : 'Plan'}
          </label>
          <select
            id="academy-plan"
            name="planCode"
            value={selectedPlanCode}
            onChange={(e) => onPlanCodeChange(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-(--bg-surface-subtle) border border-(--border-subtle) text-sm text-(--text-main) font-medium focus:border-(--accent-primary) focus:outline-none"
          >
            {selectablePlans(plans, isAr ? 'ar' : 'en', academy.planCode).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}: {o.description}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-(--border-subtle)">
          <Button type="button" variant="ghost" onClick={onClose}>
            {isAr ? 'إلغاء' : 'Cancel'}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => void onSave()}
            isLoading={isLoading}
          >
            {isLoading
              ? t('common.loading', isAr ? 'جارٍ الحفظ...' : 'Saving...')
              : t('common.save', isAr ? 'حفظ' : 'Save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
