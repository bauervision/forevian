import { applyAlias } from "@/lib/aliases";
import { applyCategoryRulesTo, readCatRules } from "@/lib/categoryRules";
import { rebuildFromPages } from "@/lib/import/reconcile";
import { keyForTx, readOverrides } from "@/lib/overrides";
import { StatementSnapshot, upsertStatement } from "@/lib/statements";
import { normalizePageText, NORMALIZER_VERSION } from "@/lib/textNormalizer";
import { withCanonicalCategories } from "./reconciler-canon";

/** Recompute one statement with current rules (helper used during boot/switch) */
export function recomputeOneWithRules(
  s: StatementSnapshot,
  isDemo: boolean,
  persist = true
) {
  const rules = readCatRules();
  const overrides = readOverrides();
  let txs = s.cachedTx ?? [];
  if ((!txs || !txs.length) && Array.isArray(s.pagesRaw) && s.pagesRaw.length) {
    const pagesSanitized = (s.pagesRaw || []).map(normalizePageText);
    const res = rebuildFromPages(pagesSanitized, s.stmtYear, applyAlias);
    txs = res.txs;
  }
  const withOverrides = txs.map((r) => {
    const existingOv = (r.categoryOverride ?? "").trim();
    if (existingOv && existingOv.toLowerCase() !== "uncategorized") return r;
    const k = keyForTx(r.date || "", r.description || "", r.amount ?? 0);
    const ov = (overrides[k] ?? "").trim();
    return ov && ov.toLowerCase() !== "uncategorized"
      ? { ...r, categoryOverride: ov }
      : r;
  });
  const withRules = applyCategoryRulesTo(rules, withOverrides, applyAlias);
  const normalized = withCanonicalCategories(withRules, { isDemo }); // *** CANON ***
  const nextSnap: StatementSnapshot = {
    ...s,
    cachedTx: normalized,
    normalizerVersion: Math.max(NORMALIZER_VERSION, s.normalizerVersion ?? 0),
  };
  if (persist) upsertStatement(nextSnap);
  return nextSnap;
}
