// /lib/categoryRules.ts
import { BRAND_MAP } from "./brands/catalog";
import { inferCategoryFromBrands } from "./brands/matcher";
import { canonicalizeCategoryName } from "./categories/canon";
import { stripAuthAndCard } from "./txEnrich";
import { pushCategoryRulesToCloud } from "./householdSync";

if (typeof window !== "undefined")
  (window as any).__FOREVIAN_RULES_VER__ = "rules-2025-09-10i";

const LS = "reconciler.catRules.v1";

export type CategoryRule = {
  key: string; // matching key, e.g. alias:starbucks or tok:chick_fil or str:club pilates
  category: string; // category to apply
  source: "alias" | "merchant" | "token" | "seed";
};

export function candidateKeys(
  desc: string,
  aliasLabel?: string | null
): string[] {
  const keys: string[] = [];

  const raw = String(desc || "");
  const lower = raw.toLowerCase();

  // --------- 1) alias key if we have a resolved label (strongest) ----------
  if (aliasLabel && aliasLabel.trim()) {
    keys.push(`alias:${aliasLabel.trim().toLowerCase()}`);
  }

  // --------- 2) specific banking/payment patterns (strong) -----------------
  // Prefer these before any generic tokens so "online pmt" ≠ "transfer"
  const bankKeys = specificBankingKeys(lower);
  keys.push(...bankKeys);

  // --------- 3) token keys (phrase → unigram fallback) ---------------------
  // Use normalized tokens (stopwords removed) so we don't emit tok:capital_one
  const toks = normalizeTokens(raw);
  const phrase2 = vendorPhrase(toks); // e.g., "home_depot", "prime_video"
  if (phrase2) keys.push(`tok:${phrase2}`);
  if (toks[0]) keys.push(`tok:${toks[0]}`); // unigram fallback (less preferred)

  // de-dup while preserving order
  return Array.from(new Set(keys));
}

export function writeCatRules(rules: CategoryRule[]) {
  try {
    localStorage.setItem(LS, JSON.stringify(rules));
  } catch {}
  pushCategoryRulesToCloud(rules);
}

// --- stopwords + normalizer ---
const STOP = new Set([
  "the",
  "a",
  "an",
  "and",
  "of",
  "on",
  "for",
  "with",
  "to",
  "from",
  "at",
  "in",
  "by",
  "purchase",
  "authorized",
  "recurring",
  "payment",
  "intl",
  "card",
  "www",
  "com",
  "bill",
  "store",
  "retail",
  "services",
  "inc",
  "llc",
  "co",
  "corp",
  "company",
  "online", // kept as stopword for generic tokens; we add a specific key separately
  "xfer",
  "epay",
  "thank",
  "you",
  // bank-brand generics that created over-broad keys:
  "capital",
  "one",

  // common city/state/usps bits we often see
  "va",
  "nc",
  "sc",
  "md",
  "dc",
  "ny",
  "nj",
  "pa",
  "ga",
  "fl",
  "ca",
  "tx",
  "az",
  "nm",
  "oh",
  "mi",
  "wi",
  "il",
  "wa",
  "or",
  "co",
  "ut",
  "al",
  "ar",
  "tn",
  "ky",
  "mo",
  "mn",
  "ia",
  "ks",
  "ne",
  "sd",
  "nd",
  "id",
  "mt",
  "wy",
  "ok",
  "la",
  "ms",
  "wv",
  "nh",
  "vt",
  "me",
  "ma",
  "ct",
  "ri",
  "de",
  "chesapeake",
  "norfolk",
  "virginia",
  "beach",
  "newport",
  "news",
  "suffolk",
  "hampton",
  "portsmouth",
  "williamsburg",
  "yorktown",
  "poquoson",
  "smithfield",
  "greenbrier",
  "kempsville",
  "hilltop",
  "oceanfront",
  "selden",
  "blvd",
  "pkwy",
  "hwy",
  "ste",
  "suite",
  "usa",
]);

// Reward-like categories we should NEVER apply to expenses (negatives)
const REWARD_CATS = new Set(["cashback", "rewards", "points"]);

// Payment intermediaries / rails that wrap many unrelated merchants and
// must never act as a merchant identity by themselves.
export const PAYMENT_INTERMEDIARY_TOKENS = new Set([
  "paypal",
  "pypl",
  "venmo",
  "zelle",
  "cashapp",
  "square",
  "toast",
  "stripe",
  "shopify",
  "klarna",
  "afterpay",
  "affirm",
  "applepay",
  "aplpay",
  "googlepay",
  "gpay",
  "samsungpay",
  "wepay",
  "braintree",
  "inst",
  "transfer",
  "xfer",
  "ach",
  "eft",
  "wire",
  "pmt",
  "pymt",
  "web",
  "pos",
  "debit",
  "credit",
  "checkcard",
  "chkcard",
  "echeck",
  "autopay",
  "billpay",
  "ppd",
  "ccd",
  "ctx",
  "des",
  "indn",
]);

export function isPaymentIntermediary(desc: string): boolean {
  const s = String(desc || "").toLowerCase();
  return /\b(paypal|pypl|venmo|zelle|cash\s*app|cashapp)\b/i.test(s);
}

// Generic, too-broad unigrams we won't keep as rules
const BAD_UNIGRAMS = new Set([
  "cash",
  "back",
  "cashback",
  "reward",
  "rewards",
  "points",
  "bonus",
  "credit",
  "debit",
  "purchase",
  "payment",
  ...PAYMENT_INTERMEDIARY_TOKENS,
]);

const ALLOWED_BANKING_KEYS = new Set([
  "online_pmt",
  "balance_transfer",
  "external_transfer",
  "internal_transfer",
  "online_transfer",
]);

function isWeakTokenKey(body: string): boolean {
  if (!body) return true;
  if (ALLOWED_BANKING_KEYS.has(body)) return false;
  if (STOP.has(body)) return true;
  if (!body.includes("_")) {
    return body.length <= 3 || BAD_UNIGRAMS.has(body);
  }
  const parts = body.split("_").filter(Boolean);
  if (!parts.length) return true;
  // Reject phrases composed only of stopwords/intermediaries (e.g. paypal_inst, paypal_transfer)
  // or legacy rules prefixed with a payment rail (e.g. paypal_adobe, venmo_payment)
  if (PAYMENT_INTERMEDIARY_TOKENS.has(parts[0])) return true;
  return parts.every((p) => STOP.has(p) || BAD_UNIGRAMS.has(p));
}

function normalizeTokens(s: string): string[] {
  const cleaned = stripAuthAndCard(s)
    .toLowerCase()
    // preserve well-known numeric merchant names before stripping digits
    .replace(/\b7\s*[-\s]?\s*(?:11|eleven)\b/g, " seven eleven ")
    // strip common aggregator prefixes like "SQ *", "TST*", "SP *", "PAYPAL *"
    .replace(/\b(?:sq|tst|sp|pypl|paypal)\s*\*/g, " ")
    .replace(/#\s*\d+/g, " ") // drop store numbers like "#4656"
    .replace(/[\d]+/g, " ") // drop numbers
    .replace(/[^a-z\s]/g, " ") // keep letters
    .replace(/\s+/g, " ") // collapse
    .trim();

  return cleaned
    .split(" ")
    .filter(
      (t) =>
        t && !STOP.has(t) && !PAYMENT_INTERMEDIARY_TOKENS.has(t) && t.length > 2
    );
}

// pick the first 2 meaningful tokens, e.g. "home depot" → home_depot; "butchers son" → butchers_son
function vendorPhrase(tokens: string[]): string {
  if (!tokens.length) return "";
  const take = tokens.slice(0, 2);
  return take.join("_");
}

// --- Specific banking/payment detectors (return ordered strong keys) -------
function specificBankingKeys(lowerDesc: string): string[] {
  // Never emit broad banking/transfer keys for P2P / payment-intermediary lines
  // (e.g. "PayPal Transfer", "PayPal Inst Xfer Adobe") so unrelated PayPal rows don't collide.
  if (isPaymentIntermediary(lowerDesc)) {
    return [];
  }
  const out: string[] = [];
  // Online Payment (multiple phrasings to a single strong token)
  if (/\bonline\s+(?:pmt|payment|pymt)\b/.test(lowerDesc)) {
    out.push("tok:online_pmt");
  }
  // Balance Transfer
  if (/\bbalance\s+transfer\b/.test(lowerDesc)) {
    out.push("tok:balance_transfer");
  }
  // External Transfer
  if (/\bexternal\s+transfer\b/.test(lowerDesc)) {
    out.push("tok:external_transfer");
  }
  // Internal / Online Transfer
  if (/\binternal\s+transfer\b/.test(lowerDesc)) {
    out.push("tok:internal_transfer");
  }
  if (/\bonline\s+(?:transfer|xfer)\b/.test(lowerDesc)) {
    out.push("tok:online_transfer");
  }
  return out;
}

// --- derive persistent rule key(s) when the user edits a transaction's category ---
export function deriveRuleKeysForEdit(
  desc: string,
  aliasLabel?: string | null,
  extraPhraseKeys: string[] = []
): string[] {
  const out: string[] = [...extraPhraseKeys];
  const raw = String(desc || "");

  // 1) Explicit alias (strongest) — still continue to emit the merchant token key
  //    so components reading different alias stores stay 100% consistent.
  if (aliasLabel && aliasLabel.trim()) {
    out.push(`alias:${aliasLabel.trim().toLowerCase()}`);
  }

  // 2) Specific banking/payment patterns (never for P2P intermediaries)
  const bankKeys = specificBankingKeys(raw.toLowerCase());
  if (bankKeys.length) {
    out.push(bankKeys[0]);
    return Array.from(new Set(out));
  }

  // 3) Normalized merchant token key (prefer 2-word vendor phrase like tok:chick_fil
  //    or tok:instant_ink, else strong 4+ char unigram like tok:netflix or tok:target).
  const toks = normalizeTokens(raw);
  const phrase = vendorPhrase(toks);
  if (phrase && phrase.includes("_") && !isWeakTokenKey(phrase)) {
    out.push(`tok:${phrase}`);
  } else if (toks[0] && !isWeakTokenKey(toks[0])) {
    out.push(`tok:${toks[0]}`);
  } else if (!isPaymentIntermediary(raw)) {
    // 4) Fallback for short-token merchants (e.g. "CVS #0412", "KFC #123", "UPS"):
    //    derive a clean user phrase rule (str:) stripped of auth/card/dates/phone/store#/state.
    const cleanMerchant = stripAuthAndCard(raw)
      .replace(/^\s*\d{1,2}\/\d{1,2}\s+/, "")
      .replace(
        /^\s*(?:purchase|recurring\s+payment)\s+authorized\s+on\s+\d{1,2}\/\d{1,2}\s*/i,
        ""
      )
      .replace(/\b\d{3}[-\s]?\d{3}[-\s]?\d{4}\b/g, " ")
      .replace(/#\s*\d+/g, " ")
      .replace(/\b\d+\b/g, " ")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(" ")
      .filter((w) => w && !STOP.has(w) && !PAYMENT_INTERMEDIARY_TOKENS.has(w))
      .slice(0, 3)
      .join(" ");

    if (
      cleanMerchant.length >= 3 &&
      !STOP.has(cleanMerchant) &&
      !BAD_UNIGRAMS.has(cleanMerchant) &&
      !PAYMENT_INTERMEDIARY_TOKENS.has(cleanMerchant)
    ) {
      out.push(`str:${cleanMerchant}`);
    }
  }

  // 3b) For "<Brand> *<VariableEvent/School>" ticketing/merchant descriptors
  //     (e.g. "Gofan Tix-* Hickor", "Gofan *Grassfield"), also emit the strong
  //     leading brand unigram ("tok:gofan") so different schools/events match too.
  if (!isPaymentIntermediary(raw)) {
    const strippedForStar = stripAuthAndCard(raw)
      .toLowerCase()
      .replace(/\b(?:sq|tst|sp|pypl|paypal)\s*\*/g, " ");
    const starIdx = strippedForStar.indexOf("*");
    if (starIdx > 0) {
      const beforeStar = strippedForStar.slice(0, starIdx);
      const brandToks = normalizeTokens(beforeStar);
      if (brandToks[0] && !isWeakTokenKey(brandToks[0])) {
        out.push(`tok:${brandToks[0]}`);
      }
    }
  }

  return Array.from(new Set(out));
}

// --- derive the key we store for a row you changed ---
export function deriveKeyFromDescription(
  desc: string,
  aliasLabel?: string | null
): { key: string; source: CategoryRule["source"] } {
  // 1) Prefer alias if provided
  if (aliasLabel && aliasLabel.trim()) {
    return { key: `alias:${aliasLabel.trim().toLowerCase()}`, source: "alias" };
  }

  const raw = String(desc || "");
  const lower = raw.toLowerCase();

  // 2) Prefer specific banking/payment keys so Online Pmt ≠ Transfer
  const bankKeys = specificBankingKeys(lower);
  if (bankKeys.length) {
    return { key: bankKeys[0], source: "token" };
  }

  // 3) Fall back to normalized vendor phrase
  const toks = normalizeTokens(raw);
  const phrase = vendorPhrase(toks);
  if (phrase && phrase.includes("_")) {
    return { key: `tok:${phrase}`, source: "token" };
  }

  // 4) Finally: unigram fallback if it's not weak
  const unigram = toks[0] ?? "";
  const body = unigram || "misc";
  return { key: `tok:${body}`, source: "token" };
}

const SEEDED_STR_KEYS = new Set<string>(
  Object.values(BRAND_MAP)
    .flat()
    .map((t) => `str:${t.toLowerCase()}`)
);

// --- prune weak/ambiguous rules & migrate legacy v10 seeded str: rules ---
function pruneWeakRules(rules: CategoryRule[]): {
  pruned: CategoryRule[];
  changed: boolean;
} {
  const res: CategoryRule[] = [];
  let changed = false;
  for (const r of rules) {
    // Drop broken/empty rules poisoned as "Uncategorized"
    if (
      !r.category ||
      !r.category.trim() ||
      r.category.trim().toLowerCase() === "uncategorized"
    ) {
      changed = true;
      continue;
    }
    if (r.key.startsWith("str:")) {
      if (r.source !== "seed" && SEEDED_STR_KEYS.has(r.key.toLowerCase())) {
        res.push({ ...r, source: "seed" });
        changed = true;
      } else {
        res.push(r);
      }
      continue;
    }
    if (!r.key.startsWith("tok:")) {
      res.push(r);
      continue;
    }
    const body = r.key.slice(4).toLowerCase();
    if (isWeakTokenKey(body)) {
      changed = true;
      continue;
    }

    res.push(r);
  }
  return { pruned: res, changed };
}

export function readCatRules(): CategoryRule[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || "[]");
    const arr = Array.isArray(raw) ? raw : [];
    const { pruned, changed } = pruneWeakRules(arr);
    if (changed) writeCatRules(pruned); // persist cleanup/migration once
    return pruned;
  } catch {
    return [];
  }
}

export type TxLike = {
  id: string;
  description: string;
  amount: number;
  category?: string;
  categoryOverride?: string;
};

function cashBackEmbeddedAmount(desc: string): number | null {
  // e.g. "with Cash Back $ 20.00 ...", "cash back $20"
  const m = String(desc || "")
    .toLowerCase()
    .match(/\bcash\s*back\b.*?\$?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.\d{2})?)/i);
  if (!m) return null;
  const n = Number((m[1] || "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}
function nearlyEqual(a: number, b: number, cents = 0.01) {
  return Math.abs(a - b) <= cents;
}

/**
 * Normalize description/brand text so hyphens, apostrophes, and punctuation
 * match reliably (e.g. "CHICK-FIL-A #01234" matches "chick fil a", "WAL-MART" matches "wal mart").
 */
function normalizeForBrandMatch(s: string): string {
  return stripAuthAndCard(String(s || ""))
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9+&]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Minimal auto-categorizer (only used if no rule matches) ----------
function autoInferCategory(desc: string, amount: number): string | undefined {
  const dRaw = (desc || "").toLowerCase();
  const dNorm = normalizeForBrandMatch(desc);

  if (/\bcash\s*back\b/.test(dRaw) && amount >= 0) return "Cash Back";

  // Pass 1: all non-Debt vendor buckets via BRAND_MAP (match both raw & punctuation-normalized)
  for (const [cat, terms] of Object.entries(BRAND_MAP)) {
    if (cat === "Cash Back" || cat === "Uncategorized" || cat === "Debt")
      continue;
    if (
      terms.some((t) => {
        const tRaw = t.toLowerCase();
        const tNorm = normalizeForBrandMatch(t);
        return (
          dRaw.includes(tRaw) || (tNorm.length >= 2 && dNorm.includes(tNorm))
        );
      })
    ) {
      return canonicalizeCategoryName(cat);
    }
  }

  // Debt (gated): require servicer OR bank+loan context
  const hasServicer =
    /\b(navient|nelnet|aidvantage|mohela|great lakes|sallie mae|cardmember services|auto finance|lendingclub|upstart|marcus|prosper|best egg|one\s*main)\b/.test(
      dNorm
    );
  const bankWithLoan =
    /\b(chase|capital one|truist)\b/.test(dNorm) &&
    /\b(loan|auto finance|card payment|installment|instalment|student loan|personal loan)\b/.test(
      dNorm
    );
  if (hasServicer || bankWithLoan) return "Debt";

  // Transfers -> Savings
  if (
    /\bonline\s+(?:transfer|xfer)\b/.test(dNorm) ||
    /\binternal\s+transfer\b/.test(dNorm)
  )
    return "Transfer: Savings";

  // Generic P2P → leave neutral
  if (/\b(zelle|venmo|paypal)\b/.test(dNorm)) return "Uncategorized";

  return undefined;
}

// Preserve row shape (e.g., Transaction) using a generic:
export function applyCategoryRulesTo<T extends TxLike>(
  rules: CategoryRule[],
  rows: T[],
  aliasFn?: (s: string) => string | null
): T[] {
  // Separate user-defined rules (highest priority) from seeded BRAND_MAP rules
  const userPhraseRules = rules
    .filter((r) => r.key.startsWith("str:") && r.source !== "seed")
    .map((r) => ({
      termRaw: r.key.slice(4).toLowerCase(),
      termNorm: normalizeForBrandMatch(r.key.slice(4)),
      category: r.category,
    }))
    .filter((pr) => pr.termRaw.length >= 2);

  const seedPhraseRules = rules
    .filter((r) => r.key.startsWith("str:") && r.source === "seed")
    .map((r) => ({
      termRaw: r.key.slice(4).toLowerCase(),
      termNorm: normalizeForBrandMatch(r.key.slice(4)),
      category: r.category,
    }))
    .filter((pr) => pr.termRaw.length >= 2);

  // User alias/tok rules
  const map = new Map(
    rules
      .filter((r) => r.key.startsWith("alias:") || r.key.startsWith("tok:"))
      .map((r) => [r.key, r.category])
  );

  const normDescRaw = (s: string) =>
    stripAuthAndCard(String(s || "")).toLowerCase();

  return rows.map((r) => {
    const amt = r.amount ?? 0;
    const desc = r.description || "";

    // --- Cash Back precedence ---
    const embedded = cashBackEmbeddedAmount(desc);
    if (embedded != null && Math.abs(amt) - embedded <= 0.01) {
      return {
        ...r,
        category: "Cash Back",
        categoryOverride: r.categoryOverride ?? "Cash Back",
      } as T;
    }

    // --- Respect explicit override if present (ignore stale "Uncategorized" overrides) ---
    if (
      r.categoryOverride &&
      r.categoryOverride.trim() &&
      r.categoryOverride.trim().toLowerCase() !== "uncategorized"
    ) {
      return r;
    }

    let cat: string | undefined;
    const ndRaw = normDescRaw(desc);
    const ndNorm = normalizeForBrandMatch(desc);

    // A) User-defined phrase rules (disambiguators & short-token merchants) first
    if (!cat && userPhraseRules.length) {
      const hit = userPhraseRules.find((pr) => {
        if (pr.termNorm.length <= 3) {
          // Short 3-char merchant codes like "cvs", "kfc", "ups" must match on word boundaries
          const rx = new RegExp(
            `(?:^|\\s)${pr.termNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`
          );
          return rx.test(ndNorm);
        }
        return (
          ndRaw.includes(pr.termRaw) ||
          (pr.termNorm.length >= 2 && ndNorm.includes(pr.termNorm))
        );
      });
      if (hit) cat = hit.category;
    }

    // B) User-defined alias/tok rules next (always beat seeded defaults!)
    if (!cat && map.size) {
      const alias = aliasFn ? aliasFn(stripAuthAndCard(desc)) : null;
      const keys = candidateKeys(desc, alias);
      for (const k of keys) {
        const hit = map.get(k);
        if (!hit) continue;
        // block points-ish on negatives, but allow Cash Back
        if (amt < 0 && /^(cashback|rewards|points)$/i.test(hit.trim()))
          continue;
        cat = hit;
        break;
      }
    }

    // C) Seeded phrase rules next
    if (!cat && seedPhraseRules.length) {
      const hit = seedPhraseRules.find(
        (pr) =>
          ndRaw.includes(pr.termRaw) ||
          (pr.termNorm.length >= 2 && ndNorm.includes(pr.termNorm))
      );
      if (hit) cat = hit.category;
    }

    // D) Built-in BRAND_MAP / auto-infer last
    if (!cat && amt !== 0) {
      const auto = autoInferCategory(desc, amt);
      if (auto) cat = auto;
    }

    if (cat) {
      const hasStaleUncatOverride =
        typeof r.categoryOverride === "string" &&
        (!r.categoryOverride.trim() ||
          r.categoryOverride.trim().toLowerCase() === "uncategorized");
      if (hasStaleUncatOverride) {
        const next = { ...r, category: cat } as T;
        delete (next as { categoryOverride?: string }).categoryOverride;
        return next;
      }
      return { ...r, category: cat } as T;
    }
    return r;
  });
}

// /lib/categoryRules.ts

function normalizeCategoryTarget(name: string): string {
  return canonicalizeCategoryName(name);
}

export function upsertCategoryRules(
  keys: string[],
  category: string,
  source: CategoryRule["source"] = "token"
) {
  if (!keys.length) return;
  const rules = readCatRules(); // already prunes persisted junk

  const safeCategory = normalizeCategoryTarget(category);
  const isClearingToUncategorized =
    !safeCategory || safeCategory.trim().toLowerCase() === "uncategorized";

  for (const key of keys) {
    if (key.startsWith("tok:")) {
      const body = key.slice(4).toLowerCase();
      if (isWeakTokenKey(body)) {
        continue; // skip writing weak or intermediary token rule
      }
    }

    const idx = rules.findIndex((r) => r.key === key);
    if (isClearingToUncategorized) {
      // Don't persist broken "Uncategorized" rules; clear any prior user rule instead
      if (idx >= 0 && rules[idx].source !== "seed") {
        rules.splice(idx, 1);
      }
      continue;
    }
    if (idx >= 0) {
      // Never let a background seed overwrite an existing user-defined rule
      if (source === "seed" && rules[idx].source !== "seed") continue;
      rules[idx] = { ...rules[idx], category: safeCategory, source };
    } else {
      rules.push({ key, category: safeCategory, source });
    }
  }
  writeCatRules(rules);
}

/**
 * Self-healing backfill: scan already-categorized rows across saved statements
 * (oldest -> newest) and synthesize any missing user rule keys (e.g. rules that
 * were previously pruned due to the legacy slash-category canonicalizer bug).
 * Never overwrites an existing user-defined rule and skips payment intermediaries
 * and Cash Back split rows.
 */
export function backfillCategoryRulesFromStatements(
  statements: Array<{
    stmtYear?: number;
    stmtMonth?: number;
    cachedTx?: TxLike[];
  }>,
  aliasFn?: (desc: string) => string | null
): number {
  if (!Array.isArray(statements) || !statements.length) return 0;

  const rules = readCatRules();
  const existingUserKeys = new Set(
    rules.filter((r) => r.source !== "seed").map((r) => r.key)
  );

  // Process oldest -> newest so more recent categorizations win when filling gaps
  const ordered = [...statements].sort(
    (a, b) =>
      (a.stmtYear ?? 0) - (b.stmtYear ?? 0) ||
      (a.stmtMonth ?? 0) - (b.stmtMonth ?? 0)
  );

  const pending = new Map<string, CategoryRule>();

  for (const s of ordered) {
    const txs = Array.isArray(s?.cachedTx) ? s.cachedTx : [];
    for (const tx of txs) {
      if ((tx.amount ?? 0) >= 0) continue;
      const ov = (tx.categoryOverride ?? "").trim();
      if (!ov || ov.toLowerCase() === "uncategorized") continue;
      const desc = (tx.description || "").trim();
      if (!desc) continue;
      if (isPaymentIntermediary(desc)) continue;
      if (/\bcash\s*back\b/i.test(desc)) continue;

      const safeCat = normalizeCategoryTarget(ov);
      if (!safeCat || safeCat.toLowerCase() === "uncategorized") continue;

      const aliasLabel = aliasFn ? aliasFn(stripAuthAndCard(desc)) : null;
      const keys = deriveRuleKeysForEdit(desc, aliasLabel, []);
      for (const key of keys) {
        if (existingUserKeys.has(key)) continue;
        if (
          key.startsWith("tok:") &&
          isWeakTokenKey(key.slice(4).toLowerCase())
        )
          continue;
        pending.set(key, {
          key,
          category: safeCat,
          source: key.startsWith("alias:") ? "alias" : "token",
        });
      }
    }
  }

  if (!pending.size) return 0;

  const next = [...rules];
  for (const [key, rule] of pending.entries()) {
    const idx = next.findIndex((r) => r.key === key);
    if (idx >= 0) {
      if (next[idx].source === "seed") {
        next[idx] = rule;
      }
    } else {
      next.push(rule);
    }
  }

  writeCatRules(next);
  return pending.size;
}
