import { applyAlias } from "@/lib/aliases";
import {
  candidateKeys,
  PAYMENT_INTERMEDIARY_TOKENS,
} from "@/lib/categoryRules";
import { stripAuthAndCard } from "@/lib/txEnrich";

/** Tokens we ignore for matching “same merchant” so we don’t over-apply. */
export const GENERIC_TOKENS = new Set([
  "store",
  "market",
  "supermarket",
  "mart",
  "fuel",
  "gas",
  "station",
  "pharmacy",
  "shop",
  "online",
  "purchase",
  "payment",
  "services",
  "service",
  "llc",
  "inc",
  "the",
  // Added to avoid transfer/bank collisions
  "transfer",
  "bank",
  "banking",
  "account",
  "ref",
  ...PAYMENT_INTERMEDIARY_TOKENS,
]);

/** Tokens we *never* want to write rules for (too generic → causes collisions). */
export const RULE_STOP_TOKENS = new Set([
  "transfer",
  "online",
  "bank",
  "banking",
  "account",
  "payment",
  "services",
  "service",
  "ref",
  "transaction",
  "to",
  "from",
  ...PAYMENT_INTERMEDIARY_TOKENS,
]);

export function merchantTokenSet(desc: string): Set<string> {
  const cleaned = stripAuthAndCard(desc || "");
  const alias = applyAlias(cleaned);

  // 1) If an explicit merchant alias matched (and isn't just a generic payment rail),
  //    use the alias as the exact merchant identity.
  if (alias && alias.trim()) {
    const normAlias = alias.trim().toLowerCase();
    const aliasWords = normAlias.split(/[^a-z0-9]+/).filter(Boolean);
    const isOnlyGeneric =
      aliasWords.length > 0 && aliasWords.every((w) => GENERIC_TOKENS.has(w));
    if (!isOnlyGeneric) {
      return new Set([`alias:${normAlias}`]);
    }
  }

  // 2) Otherwise derive merchant token(s) from candidateKeys (already stripped of
  //    payment intermediaries like PayPal / Inst Xfer / Venmo / Zelle).
  const keys = candidateKeys(desc || "", null);
  const phrases: string[] = [];
  const unigrams: string[] = [];

  for (const k of keys) {
    if (!k.startsWith("tok:")) continue;
    const tok = k.slice(4).toLowerCase();
    if (tok.length <= 3) continue;
    if (GENERIC_TOKENS.has(tok)) continue;

    if (tok.includes("_")) {
      const parts = tok.split("_").filter(Boolean);
      if (
        parts.length >= 2 &&
        !PAYMENT_INTERMEDIARY_TOKENS.has(parts[0]) &&
        !parts.every((p) => GENERIC_TOKENS.has(p))
      ) {
        phrases.push(tok);
      }
    } else {
      unigrams.push(tok);
    }
  }

  // Prefer the specific 2-word vendor phrase alone when available so "home_depot"
  // doesn't also emit "home" and collide with "home_goods".
  if (phrases.length) {
    return new Set([phrases[0]]);
  }
  if (unigrams.length) {
    return new Set([unigrams[0]]);
  }
  return new Set();
}

export function anyIntersect(a: Set<string>, b: Set<string>) {
  for (const x of a) if (b.has(x)) return true;
  return false;
}
