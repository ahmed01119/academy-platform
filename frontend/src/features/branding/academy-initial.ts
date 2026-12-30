/** Words that start most academy names and say nothing about which one it is. */
const GENERIC_WORDS = new Set(['أكاديمية', 'اكاديمية', 'اكاديميه', 'أكاديميه', 'نادي', 'academy']);

/** The letter shown in place of a missing logo: «أكاديمية النجوم» → «ن», "Stars Academy" → "S". */
export function academyInitial(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const word = words.find((w) => !GENERIC_WORDS.has(w.toLowerCase())) ?? words[0] ?? '';
  const withoutArticle = /^ال.{2,}/u.test(word) ? word.slice(2) : word;
  return (Array.from(withoutArticle)[0] ?? '').toUpperCase();
}
