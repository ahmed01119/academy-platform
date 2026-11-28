import { redirect } from 'next/navigation';

/**
 * The former attendance hub repeated links that live in the menu (quick attendance, scanner, reports). One page per
 * task (owner decision 2026-11-28): attendance sheets are listed on the sessions page.
 */
export default function AttendanceHubRedirect() {
  redirect('/sessions');
}
