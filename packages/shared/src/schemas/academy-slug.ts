/**
 * An academy's link (slug) from its name, in Latin letters: "Nile Stars FC" → "nile-stars-fc" and
 * "أكاديمية النسور" → "academy-alnsor". Arabic letters are written in Latin by sound (Egyptian reading: ج → g), so an
 * Arabic name gives a readable link instead of the bare fallback "academy" / "academy-1" (owner request 2026-11-30).
 * Returns '' when nothing usable is left; callers fall back to their own default.
 */
const ARABIC_TO_LATIN: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'e',
  آ: 'aa',
  ٱ: 'a',
  ء: '',
  ئ: 'e',
  ؤ: 'o',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'g',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'k',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'o',
  ي: 'y',
  ى: 'a',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

/** Whole words with a usual English form. */
const ARABIC_WORDS: Record<string, string> = {
  أكاديمية: 'academy',
  اكاديمية: 'academy',
  أكاديميه: 'academy',
  اكاديميه: 'academy',
};

export const ACADEMY_SLUG_MAX_LENGTH = 50;

export function academySlugFromName(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/[ً-ٰٟـ]/g, '') // harakat, dagger alif, tatweel
    .split(/\s+/)
    .map((word) => ARABIC_WORDS[word] ?? word)
    .join(' ')
    .replace(/[؀-ۿ]/g, (ch) => ARABIC_TO_LATIN[ch] ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ACADEMY_SLUG_MAX_LENGTH)
    .replace(/-+$/, '');
}
