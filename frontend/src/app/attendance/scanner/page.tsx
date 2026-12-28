'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Permission } from '@academy/shared';
import type { AccessRule } from '@/lib/auth/access-rules';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { useLocale } from '@/contexts/locale-context';
import { useToast } from '@/components/ui/Toast';

const PAGE_ACCESS: AccessRule = { anyOf: [Permission.ATTENDANCE_MARK] };

/**
 * QR attendance is part of quick attendance now (owner decision 2026-12-28): this old address opens the quick
 * attendance screen with the camera, so bookmarks and older links keep working.
 */
export default function ScannerRedirectPage() {
  const router = useRouter();
  const { isRtl } = useLocale();
  const { toast } = useToast();
  useAccessGuard(PAGE_ACCESS, {
    onForbidden: () =>
      toast.error(
        isRtl
          ? 'صلاحيات دورك لا تشمل مسح الحضور.'
          : 'Your role does not include scanning attendance.',
      ),
  });
  useEffect(() => {
    router.replace('/attendance/branch?scan=1');
  }, [router]);
  return null;
}
