import {
  readIndex,
  StatementSnapshot,
  upsertStatement,
  writeCurrentId,
} from "@/lib/statements";
import { anyIntersect, merchantTokenSet } from "./tokenizer";
import { isPaymentIntermediary, readCatRules } from "@/lib/categoryRules";
import { NORMALIZER_VERSION } from "@/lib/textNormalizer";
import { recomputeOneWithRules } from "./reconciler-parse";
import { isCashBackLine } from "./cashback";
import { keyForTx, readOverrides } from "@/lib/overrides";

export function bulkApplyOverrideAcrossAllStatements(
  anchorDesc: string,
  label: string,
  isDemo: boolean,
  options?: {
    anchorAmount?: number;
    excludeStatementId?: string;
  }
) {
  const anchorTokens = merchantTokenSet(anchorDesc || "");
  if (!anchorTokens.size) return;

  const anchorIsCB = isCashBackLine(
    options?.anchorAmount ?? -1,
    anchorDesc || ""
  );
  const overrides = readOverrides();

  const idx = readIndex();
  readCatRules(); // ensure rules loaded

  for (const id of Object.keys(idx)) {
    if (options?.excludeStatementId && id === options.excludeStatementId) {
      continue;
    }
    const s = idx[id];

    // Start from rules-applied + canonicalized snapshot without writing if nothing matched
    const snap = recomputeOneWithRules(s, isDemo, false); // *** CANON inside ***
    const txs = Array.isArray(snap.cachedTx) ? snap.cachedTx : [];

    // Find candidates in this statement by token intersection
    const candidates = txs.filter((r) => {
      if ((r.amount ?? 0) >= 0) return false;
      const desc = (r.description || "").trim();
      if (!desc) return false;
      if (!anyIntersect(anchorTokens, merchantTokenSet(desc))) return false;
      if (isCashBackLine(r.amount ?? 0, desc) !== anchorIsCB) return false;
      // Never overwrite an explicitly pinned payment-intermediary row (e.g. PayPal/Venmo)
      if (isPaymentIntermediary(desc)) {
        const rk = keyForTx(r.date || "", r.description || "", r.amount ?? 0);
        if (overrides[rk] && overrides[rk] !== label) return false;
      }
      return true;
    });

    if (!candidates.length) continue;

    const idSet = new Set(candidates.map((r) => r.id));
    const updated = txs.map((r) =>
      idSet.has(r.id) ? { ...r, categoryOverride: label } : r
    );

    const nextSnap: StatementSnapshot = {
      ...snap,
      cachedTx: updated, // overrides don't change base cat, so no need to re-canon here
      normalizerVersion: Math.max(
        NORMALIZER_VERSION,
        snap.normalizerVersion ?? 0
      ),
    };
    upsertStatement(nextSnap);
  }

  // Restore active statement selection if we excluded/preserved the active one
  if (options?.excludeStatementId) {
    writeCurrentId(options.excludeStatementId);
  }
}
