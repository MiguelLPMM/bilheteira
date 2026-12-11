/**
 * Matching the names a host types (one per line) to profiles. Pure functions, used in the
 * browser while the host edits the list.
 */

export interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  /** Nicknames, main one first (the session's groups' nicknames, then global ones). */
  nicknames: string[];
  /** A guest profile (no login, no contacts). */
  isGuest?: boolean;
}

export type NameMatch =
  | { status: "matched"; profileId: string }
  | { status: "ambiguous"; options: string[] }
  | { status: "unmatched" };

/** Case-, accent- and spacing-insensitive form: "  JOSÉ  Maria " → "jose maria". */
export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * One typed line → a clean name: emojis and symbols removed; anything before the first letter
 * ("1. ", "- ", "✅") and punctuation at the end ("!!") trimmed; spaces collapsed. Words inside stay:
 * "  2) Ana Maria 🎬 " → "Ana Maria". A closing ")" or "." after a letter is kept.
 */
export function cleanName(line: string): string {
  return line
    .replace(/[\p{Extended_Pictographic}\p{S}\u200d\ufe0f]/gu, " ")
    .replace(/^[^\p{L}]+/u, "")
    .replace(/(?<=[\p{L}\p{N}.)])[^\p{L}\p{N}.)]+$/u, "")
    .replace(/(?<![\p{L}\p{N}][.)]?)[.)]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lines of the typed list, cleaned, without blanks. */
export function parseNameList(text: string): string[] {
  return text.split(/\r?\n/).map(cleanName).filter(Boolean);
}

/**
 * Match one name against everyone, in this order: main nickname, first + last name, other
 * nicknames, first name, last name. Not greedy: everyone found by any rule counts, so one
 * person → matched, several → ambiguous (options ordered by the rule that found them).
 */
export function matchName(name: string, candidates: Candidate[]): NameMatch {
  const n = normalizeName(name);
  if (!n) return { status: "unmatched" };
  const is = (s: string) => normalizeName(s) === n;
  const rules: ((c: Candidate) => boolean)[] = [
    (c) => c.nicknames.length > 0 && is(c.nicknames[0]),
    (c) => is(`${c.firstName} ${c.lastName}`),
    (c) => c.nicknames.slice(1).some(is),
    (c) => is(c.firstName),
    (c) => is(c.lastName),
  ];
  const hits: string[] = [];
  for (const rule of rules) for (const c of candidates) if (rule(c) && !hits.includes(c.id)) hits.push(c.id);
  if (hits.length === 1) return { status: "matched", profileId: hits[0] };
  if (hits.length > 1) return { status: "ambiguous", options: hits };
  return { status: "unmatched" };
}

/** Name to show in admin screens: full name, else (guests) the main nickname. */
export function personName(firstName: string, lastName: string, nicknames: string[] = []): string {
  return `${firstName} ${lastName}`.trim() || nicknames[0] || "?";
}
