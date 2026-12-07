// /lib/categories/fuzzy.ts

function normalizeText(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Compute a fuzzy relevance score (> 0 means match, higher = better) for a category
 * given a user search query. Matches exact, prefix, word-prefix, substring,
 * initials/acronyms (e.g. "ff" -> "Fast Food", "hs" -> "Hair / Salon"),
 * ordered character subsequences (e.g. "hrsln" -> "Hair / Salon"),
 * and category hint keywords (e.g. "netflix" -> "Subscriptions").
 */
export function fuzzyScoreCategory(
  query: string,
  name: string,
  hint?: string
): number {
  const qRaw = String(query || "")
    .trim()
    .toLowerCase();
  if (!qRaw) return 1;

  const qNorm = normalizeText(qRaw);
  const qCompact = qRaw.replace(/[^a-z0-9]/g, "");
  if (!qCompact) return 1;

  const nRaw = String(name || "")
    .trim()
    .toLowerCase();
  const nNorm = normalizeText(nRaw);
  const nWords = nNorm ? nNorm.split(" ") : [];

  // 1) Exact match
  if (nRaw === qRaw || (qNorm && nNorm === qNorm)) return 1000;

  // 2) Starts-with match
  if (nRaw.startsWith(qRaw) || (qNorm && nNorm.startsWith(qNorm))) return 850;

  // 3) Word-start match (any word starts with query, or multi-word prefix match)
  const qWords = qNorm ? qNorm.split(" ") : [];
  if (qWords.length === 1 && nWords.some((w) => w.startsWith(qWords[0]))) {
    return 720;
  }
  if (
    qWords.length > 1 &&
    qWords.every((qw) => nWords.some((nw) => nw.startsWith(qw)))
  ) {
    return 700;
  }

  // 4) Substring match on name
  const rawIdx = nRaw.indexOf(qRaw);
  if (rawIdx >= 0) return 560 - Math.min(rawIdx, 60);
  if (qNorm) {
    const normIdx = nNorm.indexOf(qNorm);
    if (normIdx >= 0) return 540 - Math.min(normIdx, 60);
  }

  // 5) Acronym / initials match (e.g. "ff" -> "Fast Food", "hs" -> "Hair / Salon")
  if (qCompact.length >= 2 && nWords.length >= 2) {
    const initials = nWords.map((w) => w[0]).join("");
    if (initials.startsWith(qCompact)) return 460;
    if (initials.includes(qCompact)) return 420;
  }

  // 6) Ordered character subsequence match across name
  const nCompact = nNorm.replace(/\s+/g, "");
  let qi = 0;
  let lastMatch = -1;
  let consecutive = 0;
  let gaps = 0;

  for (let ni = 0; ni < nCompact.length && qi < qCompact.length; ni++) {
    if (nCompact[ni] === qCompact[qi]) {
      if (lastMatch === ni - 1) {
        consecutive++;
      } else if (lastMatch >= 0) {
        gaps += ni - lastMatch - 1;
      }
      lastMatch = ni;
      qi++;
    }
  }
  if (qi === qCompact.length) {
    const base = 260 + consecutive * 18 - Math.min(gaps * 4, 100);
    return Math.max(120, base);
  }

  // 7) Fallback match against hint keywords (e.g. "netflix" -> Subscriptions)
  const hNorm = normalizeText(hint || "");
  if (hNorm && qNorm) {
    const hWords = hNorm.split(" ");
    if (hWords.some((w) => w.startsWith(qNorm))) return 90;
    if (hNorm.includes(qNorm)) return 65;
  }

  return 0;
}
