'use client';

import React, { useEffect, useState } from 'react';
import type { AttendanceRosterItem, AttendanceStatus } from '@academy/shared';
import { Modal } from '@/components/ui/Modal';
import { apiClient } from '@/api/client';
import { useToast } from '@/components/ui/Toast';
import { getErrorMessage } from '@/lib/http/api-error';

type CorrectableStatus = Exclude<AttendanceStatus, 'UNMARKED'>;

interface AttendanceCorrectionDialogProps {
  item: AttendanceRosterItem | null;
  locale: string;
  onClose: () => void;
  onCorrected: () => void;
}

const STATUSES: CorrectableStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];

/**
 * Corrects one player's attendance after the session (owner decision 2026-11-28: once attendance closes, only an
 * admin, the owner or platform staff change it, always with a reason; the change is kept in the correction log).
 */
export function AttendanceCorrectionDialog({
  item,
  locale,
  onClose,
  onCorrected,
}: AttendanceCorrectionDialogProps) {
  const { toast } = useToast();
  const isAr = locale === 'ar';
  const [status, setStatus] = useState<CorrectableStatus>('PRESENT');
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (item) {
      setStatus(item.status === 'UNMARKED' ? 'PRESENT' : (item.status as CorrectableStatus));
      setReason('');
    }
  }, [item]);

  const labels: Record<CorrectableStatus, string> = {
    PRESENT: isAr ? 'حاضر' : 'Present',
    LATE: isAr ? 'متأخر' : 'Late',
    ABSENT: isAr ? 'غائب' : 'Absent',
    EXCUSED: isAr ? 'بعذر' : 'Excused',
  };
  const reasonValid = reason.trim().length >= 3;
  const unchanged = item?.status === status;

  const save = async () => {
    if (!item || !reasonValid || unchanged) return;
    setIsSaving(true);
    try {
      await apiClient.attendance.correctAttendance({
        recordId: item.recordId,
        newStatus: status,
        reason: reason.trim(),
        expectedVersion: item.version,
      });
      toast.success(isAr ? 'اتسجل التصحيح.' : 'Correction saved.');
      onCorrected();
      onClose();
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر حفظ التصحيح' : 'Could not save the correction'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(item)}
      onClose={onClose}
      size="sm"
      title={isAr ? 'تصحيح الحضور' : 'Correct attendance'}
      description={item?.playerName}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-(--border-subtle) px-4 py-2 text-xs font-semibold text-(--text-main)"
          >
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!reasonValid || unchanged || isSaving}
            className="rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {isSaving ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : isAr ? 'حفظ التصحيح' : 'Save'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-(--text-muted)">
            {isAr ? 'الحالة الصحيحة' : 'Correct status'}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {STATUSES.map((s) => (
              <label
                key={s}
                className={`flex cursor-pointer items-center justify-center rounded-xl border px-3 py-2 text-xs font-bold ${
                  status === s
                    ? 'border-(--accent-primary) bg-(--accent-primary)/10 text-(--accent-primary)'
                    : 'border-(--border-subtle) text-(--text-main)'
                }`}
              >
                <input
                  type="radio"
                  name="correction-status"
                  value={s}
                  checked={status === s}
                  onChange={() => setStatus(s)}
                  className="sr-only"
                />
                {labels[s]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-(--text-muted)">
            {isAr ? 'السبب (إجباري)' : 'Reason (required)'}
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-2 text-sm"
            placeholder={
              isAr ? 'مثلاً: ولي الأمر بعت عذر طبي' : 'e.g. the parent sent a medical note'
            }
          />
        </label>
      </div>
    </Modal>
  );
}
