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
  key: string; // matching key, e.g. alias:starbucks  or tok:home_depot
  category: string; // category to apply
  source: "alias" | "merchant" | "token";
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
  "instant",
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
  return /\b(paypal|pypl|venmo|zelle|cash\s*app|cashapp|sq\s*\*|tst\s*\*|sp\s*\*)\b/i.test(
    s
  );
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

// --- prune weak/ambiguous rules (like tok:the, tok:paypal, tok:paypal_inst) ---
function pruneWeakRules(rules: CategoryRule[]): CategoryRule[] {
  const res: CategoryRule[] = [];
  for (const r of rules) {
    if (!r.key.startsWith("tok:")) {
      res.push(r);
      continue;
    }
    const body = r.key.slice(4).toLowerCase();
    if (isWeakTokenKey(body)) continue;

    res.push(r);
  }
  return res;
}

export function readCatRules(): CategoryRule[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || "[]");
    const arr = Array.isArray(raw) ? raw : [];
    const pruned = pruneWeakRules(arr);
    if (pruned.length !== arr.length) writeCatRules(pruned); // persist cleanup once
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

// ---------- Minimal auto-categorizer (only used if no rule matches) ----------
function autoInferCategory(desc: string, amount: number): string | undefined {
  const d = (desc || "").toLowerCase();

  if (/\bcash\s*back\b/.test(d) && amount >= 0) return "Cash Back";

  // Pass 1: all non-Debt vendor buckets via BRAND_MAP
  for (const [cat, terms] of Object.entries(BRAND_MAP)) {
    if (cat === "Cash Back" || cat === "Uncategorized" || cat === "Debt")
      continue;
    if (terms.some((t) => d.includes(t))) return canonicalizeCategoryName(cat);
  }

  // Debt (gated): require servicer OR bank+loan context
  const hasServicer =
    /\b(navient|nelnet|aidvantage|mohela|great lakes|sallie mae|cardmember services|auto finance|lendingclub|upstart|marcus|prosper|best egg|one\s*main)\b/.test(
      d
    );
  const bankWithLoan =
    /\b(chase|capital one|truist)\b/.test(d) &&
    /\b(loan|auto finance|card payment|installment|instalment|student loan|personal loan)\b/.test(
      d
    );
  if (hasServicer || bankWithLoan) return "Debt";

  // Transfers -> Savings
  if (
    /\bonline\s+(?:transfer|xfer)\b/.test(d) ||
    /\binternal\s+transfer\b/.test(d)
  )
    return "Transfer: Savings";

  // Generic P2P → leave neutral
  if (/\b(zelle|venmo|paypal)\b/.test(d)) return "Uncategorized";

  return undefined;
}

// Preserve row shape (e.g., Transaction) using a generic:
export function applyCategoryRulesTo<T extends TxLike>(
  rules: CategoryRule[],
  rows: T[],
  aliasFn?: (s: string) => string | null
): T[] {
  if (!rules.length) return rows;

  // 1) Phrase rules (str:) — highest priority vendor/brand hits
  const phraseRules = rules
    .filter((r) => r.key.startsWith("str:"))
    .map((r) => ({ term: r.key.slice(4).toLowerCase(), category: r.category }))
    .filter((pr) => pr.term.length >= 2);

  // 2) alias/tok map follow after phrases
  const map = new Map(
    rules
      .filter((r) => r.key.startsWith("alias:") || r.key.startsWith("tok:"))
      .map((r) => [r.key, r.category])
  );

  // helpers
  const normDesc = (s: string) =>
    stripAuthAndCard(String(s || "")).toLowerCase();

  return rows.map((r) => {
    const amt = r.amount ?? 0;
    const desc = r.description || "";

    // --- Cash Back precedence (keep your working logic here) ---
    const embedded = cashBackEmbeddedAmount(desc);
    if (embedded != null && Math.abs(amt) - embedded <= 0.01) {
      // force this row to Cash Back regardless of other rules
      return {
        ...r,
        category: "Cash Back",
        categoryOverride: r.categoryOverride ?? "Cash Back",
      } as T;
    }

    // --- Respect explicit override if present ---
    if (r.categoryOverride && r.categoryOverride.trim()) return r;

    let cat: string | undefined;

    // A) phrase rules first
    if (!cat && phraseRules.length) {
      const nd = normDesc(desc);
      const hit = phraseRules.find((pr) => nd.includes(pr.term));
      if (hit) cat = hit.category;
    }

    // B) alias/tok rules next
    if (!cat) {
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

    // C) auto-infer last
    if (!cat && amt !== 0) {
      const auto = autoInferCategory(desc, amt);
      if (auto) cat = auto;
    }

    return cat ? ({ ...r, category: cat } as T) : r;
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

  for (const key of keys) {
    if (key.startsWith("tok:")) {
      const body = key.slice(4).toLowerCase();
      if (isWeakTokenKey(body)) {
        continue; // skip writing weak or intermediary token rule
      }
    }

    const idx = rules.findIndex((r) => r.key === key);
    if (idx >= 0)
      rules[idx] = { ...rules[idx], category: safeCategory, source };
    else rules.push({ key, category: safeCategory, source });
  }
  writeCatRules(rules);
}
