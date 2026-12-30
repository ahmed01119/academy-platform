'use client';

import React, { useEffect, useState } from 'react';
import type { AttendanceStatus } from '@academy/shared';
import { Modal } from '@/components/ui/Modal';
import { apiClient } from '@/api/client';
import { useToast } from '@/components/ui/Toast';
import { getErrorMessage } from '@/lib/http/api-error';

type CorrectableStatus = Exclude<AttendanceStatus, 'UNMARKED'>;

/** The player whose attendance in a closed session should change. */
export interface CorrectionTarget {
  sessionId: string;
  playerId: string;
  playerName: string;
  status: AttendanceStatus;
}

interface AttendanceCorrectionDialogProps {
  item: CorrectionTarget | null;
  locale: string;
  /** The owner, the admins and a coach given the permission change it at once; others send a request. */
  canApplyDirectly: boolean;
  onClose: () => void;
  onCorrected: () => void;
}

const STATUSES: CorrectableStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];

/**
 * Changes one player's attendance in a closed session (owner decisions 2026-12-28): the owner, the admins and a coach
 * given the permission change it at once; any other coach sends a request that an admin or the owner approves. The
 * reason is optional (owner decision 2026-12-29). Every change is kept in the correction log.
 */
export function AttendanceCorrectionDialog({
  item,
  locale,
  canApplyDirectly,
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
  const unchanged = item?.status === status;

  const save = async () => {
    if (!item || unchanged) return;
    setIsSaving(true);
    try {
      await apiClient.attendance.createChangeRequest({
        sessionId: item.sessionId,
        playerId: item.playerId,
        requestedStatus: status,
        reason: reason.trim() || undefined,
      });
      toast.success(
        canApplyDirectly
          ? isAr
            ? 'اتسجل التعديل.'
            : 'Change saved.'
          : isAr
            ? 'اتبعت طلب التعديل للإداري، وهيتطبق بعد الموافقة.'
            : 'Change request sent to the admin; it applies once approved.',
      );
      onCorrected();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر إرسال الطلب' : 'Could not send the request'));
    } finally {
      setIsSaving(false);
    }
  };

  const title = canApplyDirectly
    ? isAr
      ? 'تعديل الحضور'
      : 'Change attendance'
    : isAr
      ? 'طلب تعديل الحضور'
      : 'Request an attendance change';

  return (
    <Modal
      isOpen={Boolean(item)}
      onClose={onClose}
      size="sm"
      title={title}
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
            id="btn-submit-change-request"
            onClick={() => void save()}
            disabled={unchanged || isSaving}
            className="rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-(--accent-primary-fg) disabled:opacity-50"
          >
            {isSaving
              ? isAr
                ? 'جارٍ الإرسال...'
                : 'Sending...'
              : canApplyDirectly
                ? isAr
                  ? 'حفظ التعديل'
                  : 'Save change'
                : isAr
                  ? 'إرسال الطلب'
                  : 'Send request'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {!canApplyDirectly && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-(--text-main)">
            {isAr
              ? 'الحصة اتقفلت، فالتعديل محتاج موافقة الإداري.'
              : 'The session is closed: the change needs an admin’s approval.'}
          </p>
        )}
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
        <div>
          <label
            htmlFor="correction-reason"
            className="mb-1 block text-xs font-semibold text-(--text-muted)"
          >
            {isAr ? 'السبب (اختياري)' : 'Reason (optional)'}
          </label>
          <textarea
            id="correction-reason"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-2 text-sm text-(--text-main) outline-none focus:border-(--accent-primary)"
          />
        </div>
      </div>
    </Modal>
  );
}
