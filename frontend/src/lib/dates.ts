/**
 * A calendar date (YYYY-MM-DD) on this device's clock. `toISOString()` gives the UTC date instead, which is still
 * yesterday for the first two or three hours after midnight in Egypt — wrong for "today" defaults and filters.
 */
export function localDateString(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
