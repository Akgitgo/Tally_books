import type { Rankable } from "./types";

/** Lower-case and strip accents so "Café" is found by "cafe". Only used for comparing, never for display. */
function normalise(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Where each word of `text` starts (a word is a run of letters/digits). */
function wordStarts(text: string): number[] {
  return Array.from(text.matchAll(/[\p{L}\p{N}]+/gu), (m) => m.index ?? 0);
}

/** Match quality of one term against one already-normalised text, 0 (no match) to 100 (the whole text). */
function textScore(text: string, term: string, allowAcronym: boolean): number {
  if (text === term) return 100;
  if (text.startsWith(term)) return 90;
  const starts = wordStarts(text);
  // Start of a later word: "bal" finds "Trial Balance"; earlier words rank a little higher.
  for (let i = 1; i < starts.length; i += 1) {
    if (text.startsWith(term, starts[i])) return 80 - Math.min(i, 9);
  }
  // Initials: "tb" finds "Trial Balance", "fy" finds "Financial years".
  if (allowAcronym && term.length >= 2) {
    const initials = starts.map((s) => text.charAt(s)).join("");
    if (initials.startsWith(term)) return 70;
  }
  if (text.includes(term)) return 40;
  return 0;
}

/** Best score of one term over the label (weighted x10) and the keywords (weighted x5): a label hit beats a keyword hit. */
function termScore(label: string, keywords: readonly string[], term: string): number {
  let best = textScore(label, term, true) * 10;
  for (const keyword of keywords) {
    const score = textScore(keyword, term, false) * 5;
    if (score > best) best = score;
  }
  return best;
}

/**
 * Filter and order destinations for what the user has typed.
 *
 *  - Case-insensitive (and accent-insensitive); matching is on the label and on the keywords.
 *  - The query is split on spaces and EVERY word must match somewhere (label or a keyword): "new pay" finds
 *    "New voucher: Payment".
 *  - Ordering, best first: whole label, label prefix, start of a later label word, label initials, anywhere in the
 *    label, then the same tiers on keywords (always below a comparable label hit). Ties keep the original order.
 *  - An empty (or blank) query returns everything in the original order.
 *
 * Pure: never mutates `items`, no regular expressions are built from the query (so "(" or "[" are just characters).
 */
export function rankDestinations<T extends Rankable>(query: string, items: readonly T[]): T[] {
  const terms = normalise(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...items];

  const scored: { item: T; index: number; score: number }[] = [];
  items.forEach((item, index) => {
    const label = normalise(item.label);
    const keywords = (item.keywords ?? []).map(normalise);
    let points = 0;
    for (const term of terms) {
      const score = termScore(label, keywords, term);
      if (score === 0) return; // every word must match
      points += score;
    }
    scored.push({ item, index, score: points });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((s) => s.item);
}
