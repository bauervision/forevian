// app/reconciler/page.tsx
"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Filter, X } from "lucide-react";

import ProtectedRoute from "@/components/ProtectedRoute";
import StatementSwitcher from "@/components/StatementSwitcher";
import ImportStatementWizard from "@/components/ImportPagesDialog";
import CategorySelect from "@/components/CategorySelect";
import CategoryRulesManager from "@/components/CategoryRulesManager";
import WipeStatementDialog from "@/components/reconciler/WipeStatementDialog";

import { useReconcilerSelectors } from "@/app/providers/ReconcilerProvider";
import { useCategories } from "@/app/providers/CategoriesProvider";
import { useSpenders } from "@/lib/spenders";

import {
  readIndex,
  readCurrentId,
  writeCurrentId,
  upsertStatement,
  removeStatement,
  type StatementSnapshot,
} from "@/lib/statements";
import { CLOUD_SYNC_EVENT } from "@/lib/householdSync";
import { normalizePageText, NORMALIZER_VERSION } from "@/lib/textNormalizer";
import { rebuildFromPages } from "@/lib/import/reconcile";
import {
  readCatRules,
  applyCategoryRulesTo,
  upsertCategoryRules,
  deriveRuleKeysForEdit,
  isPaymentIntermediary,
  backfillCategoryRulesFromStatements,
} from "@/lib/categoryRules";
import { applyAlias } from "@/lib/aliases";
import { stripAuthAndCard, userFromLast4, prettyDesc } from "@/lib/txEnrich";
import { readOverrides, writeOverride, keyForTx } from "@/lib/overrides";

import {
  withCanonicalCategories,
  catOf,
} from "@/helpers/reconciler/reconciler-canon";
import { tagCashBackLine, isCashBackLine } from "@/helpers/reconciler/cashback";
import { merchantTokenSet, anyIntersect } from "@/helpers/reconciler/tokenizer";
import { buildDisambiguatorPhrases } from "@/helpers/reconciler/disambiguators";
import { bulkApplyOverrideAcrossAllStatements } from "@/helpers/reconciler/reconciler-bulk";
import { ToolbarButton } from "@/helpers/reconciler/ui";

/* ----------------------------- small UI helpers ---------------------------- */

const moneyFmt = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (n: number) => moneyFmt.format(n);

function calcStatementTotals(rows: { amount?: number }[]) {
  let deposits = 0;
  let withdrawals = 0;
  for (const r of rows) {
    const a = +(r.amount ?? 0);
    if (a > 0) deposits += a;
    else if (a < 0) withdrawals += Math.abs(a);
  }
  return {
    deposits: +deposits.toFixed(2),
    withdrawals: +withdrawals.toFixed(2),
  };
}

function applySavedOverrides<
  T extends {
    date?: string;
    description?: string;
    amount?: number;
    categoryOverride?: string;
  },
>(rows: T[]): T[] {
  const overrides = readOverrides();
  if (!Object.keys(overrides).length) return rows;
  return rows.map((r) => {
    const existingOv = (r.categoryOverride ?? "").trim();
    if (existingOv && existingOv.toLowerCase() !== "uncategorized") return r;
    const k = keyForTx(r.date || "", r.description || "", r.amount ?? 0);
    const ov = (overrides[k] ?? "").trim();
    return ov && ov.toLowerCase() !== "uncategorized"
      ? { ...r, categoryOverride: ov }
      : r;
  });
}

function Panel(props: React.HTMLAttributes<HTMLDivElement>) {
  const { className = "", ...rest } = props;
  return (
    <section
      className={`rounded-2xl border border-slate-700 bg-slate-900 ${className}`}
      {...rest}
    />
  );
}

/* --------------------------------- page ---------------------------------- */

export default function ReconcilerPage() {
  const pathname = usePathname();
  const isDemo = pathname?.startsWith("/demo") ?? false;
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlStatementId = searchParams?.get("statement") || "";

  // show/hide user column if multi-user setup
  const { singleUser, setupComplete } = useSpenders();
  const showUserCol = setupComplete && singleUser === false;

  const { transactions, setTransactions, inputs, setInputs } =
    useReconcilerSelectors();
  const { categories, findBySlug, findByNameCI, setAll } =
    useCategories() as any;

  const [statements, setStatements] = React.useState<
    Record<string, StatementSnapshot>
  >({});
  const [currentId, setCurrentId] = React.useState<string>("");
  const currentIdRef = React.useRef<string>("");
  currentIdRef.current = currentId;
  const [openWizard, setOpenWizard] = React.useState(false);
  const [openRulesMgr, setOpenRulesMgr] = React.useState(false);

  const [wipeOpen, setWipeOpen] = React.useState(false);
  const [justCleared, setJustCleared] = React.useState(false); // banner for re-import

  // Toast + row highlight (restored)
  const [liveMsg, setLiveMsg] = React.useState<string>("");
  const [flashIds, setFlashIds] = React.useState<Set<string>>(new Set());

  // Category filter for withdrawals view
  const ALL_CATS_SLUG = "__ALL__";
  const [categoryFilter, setCategoryFilter] =
    React.useState<string>(ALL_CATS_SLUG);

  // bootstrap once
  const booted = React.useRef(false);

  React.useEffect(() => {
    if (booted.current) return;

    const idx = readIndex();
    const haveAny = Object.keys(idx).length > 0;

    if (!haveAny) {
      if (!isDemo) {
        setStatements({});
        setTransactions([]);
        setInputs({
          beginningBalance: 0,
          totalDeposits: 0,
          totalWithdrawals: 0,
        });
        setOpenWizard(true);
        booted.current = true;
        return;
      }
      // On /demo, DemoSeeder populates readIndex() + provider state.
    }

    // choose month
    const saved = readCurrentId();
    const selected =
      new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : ""
      ).get("statement") ||
      "" ||
      saved ||
      Object.keys(idx)[0] ||
      "";

    if (!selected) {
      if (!isDemo) setOpenWizard(true);
      booted.current = true;
      return;
    }

    setCurrentId(selected);
    writeCurrentId(selected);

    // hydrate provider from snapshot
    if (!isDemo) {
      backfillCategoryRulesFromStatements(Object.values(idx), applyAlias);
    }
    const s = idx[selected];
    if (s) {
      setInputs({
        beginningBalance: s.inputs?.beginningBalance ?? 0,
        totalDeposits: s.inputs?.totalDeposits ?? 0,
        totalWithdrawals: s.inputs?.totalWithdrawals ?? 0,
      });

      const rules = readCatRules();
      let base: any[] = [];
      if (Array.isArray(s.cachedTx) && s.cachedTx.length) {
        base = s.cachedTx;
      } else if (Array.isArray(s.pagesRaw) && s.pagesRaw.length) {
        const sanitized = (s.pagesRaw || []).map(normalizePageText);
        const res = rebuildFromPages(sanitized, s.stmtYear, applyAlias);
        base = res.txs;
      }

      const withOverrides = applySavedOverrides(base);
      const withRules = applyCategoryRulesTo(rules, withOverrides, applyAlias);
      let normalized = withCanonicalCategories(withRules, { isDemo });
      normalized = tagCashBackLine(normalized);

      setTransactions(normalized);
      setStatements(readIndex());
    } else {
      setTransactions([]);
    }

    if (!isDemo) {
      const sp = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : ""
      );
      sp.set("statement", selected);
      router.replace(`${pathname}?${sp.toString()}`);
    }

    booted.current = true;
  }, [isDemo, pathname, router, setInputs, setTransactions]);

  // Live-refresh when Firestore sync updates statements/rules from another device
  React.useEffect(() => {
    if (isDemo) return;
    const onCloudSync = () => {
      const idx = readIndex();
      setStatements(idx);
      backfillCategoryRulesFromStatements(Object.values(idx), applyAlias);
      const list = Object.values(idx).sort(
        (a, b) => b.stmtYear - a.stmtYear || b.stmtMonth - a.stmtMonth
      );
      const targetId =
        (currentId && idx[currentId] ? currentId : "") ||
        readCurrentId() ||
        list[0]?.id ||
        "";
      if (!targetId || !idx[targetId]) {
        setCurrentId("");
        setTransactions([]);
        return;
      }
      setCurrentId(targetId);
      const s = idx[targetId];
      setInputs({
        beginningBalance: s.inputs?.beginningBalance ?? 0,
        totalDeposits: s.inputs?.totalDeposits ?? 0,
        totalWithdrawals: s.inputs?.totalWithdrawals ?? 0,
      });
      const rules = readCatRules();
      let base: any[] = [];
      if (Array.isArray(s.cachedTx) && s.cachedTx.length) base = s.cachedTx;
      else if (Array.isArray(s.pagesRaw) && s.pagesRaw.length) {
        const sanitized = (s.pagesRaw || []).map(normalizePageText);
        const res = rebuildFromPages(sanitized, s.stmtYear, applyAlias);
        base = res.txs;
      }
      const withOverrides = applySavedOverrides(base);
      const withRules = applyCategoryRulesTo(rules, withOverrides, applyAlias);
      let normalized = withCanonicalCategories(withRules, { isDemo: false });
      normalized = tagCashBackLine(normalized);
      setTransactions(normalized);
    };
    window.addEventListener(CLOUD_SYNC_EVENT, onCloudSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onCloudSync);
  }, [isDemo, currentId, setInputs, setTransactions]);

  // respond to external URL ?statement changes (only when URL query param itself changes,
  // never when local currentId changes right after switching or importing a new statement)
  React.useEffect(() => {
    const qid = urlStatementId;
    if (!qid || qid === currentIdRef.current) return;

    const idx = readIndex();
    if (!idx[qid]) return;

    setCurrentId(qid);
    currentIdRef.current = qid;
    writeCurrentId(qid);

    const s = idx[qid];
    setInputs({
      beginningBalance: s.inputs?.beginningBalance ?? 0,
      totalDeposits: s.inputs?.totalDeposits ?? 0,
      totalWithdrawals: s.inputs?.totalWithdrawals ?? 0,
    });

    const rules = readCatRules();
    let base: any[] = [];
    if (Array.isArray(s.cachedTx) && s.cachedTx.length) base = s.cachedTx;
    else if (Array.isArray(s.pagesRaw) && s.pagesRaw.length) {
      const sanitized = (s.pagesRaw || []).map(normalizePageText);
      const res = rebuildFromPages(sanitized, s.stmtYear, applyAlias);
      base = res.txs;
    }
    const withOverrides = applySavedOverrides(base);
    const withRules = applyCategoryRulesTo(rules, withOverrides, applyAlias);
    let normalized = withCanonicalCategories(withRules, { isDemo });
    normalized = tagCashBackLine(normalized);

    setTransactions(normalized);
    setStatements(readIndex());
  }, [urlStatementId, setInputs, setTransactions, isDemo]);

  // switcher handler (also mirrors URL synchronously for non-demo)
  function onSwitchStatement(id: string) {
    if (!id) return;
    const idx = readIndex();
    const s = idx[id];
    if (!s) return;

    setCurrentId(id);
    currentIdRef.current = id;
    writeCurrentId(id);

    setInputs({
      beginningBalance: s.inputs?.beginningBalance ?? 0,
      totalDeposits: s.inputs?.totalDeposits ?? 0,
      totalWithdrawals: s.inputs?.totalWithdrawals ?? 0,
    });

    const rules = readCatRules();
    let base: any[] = [];
    if (Array.isArray(s.cachedTx) && s.cachedTx.length) base = s.cachedTx;
    else if (Array.isArray(s.pagesRaw) && s.pagesRaw.length) {
      const sanitized = (s.pagesRaw || []).map(normalizePageText);
      const res = rebuildFromPages(sanitized, s.stmtYear, applyAlias);
      base = res.txs;
    }
    const withOverrides = applySavedOverrides(base);
    const withRules = applyCategoryRulesTo(rules, withOverrides, applyAlias);
    let normalized = withCanonicalCategories(withRules, { isDemo });
    normalized = tagCashBackLine(normalized);

    setTransactions(normalized);
    setStatements(idx);

    if (!isDemo && typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      sp.set("statement", id);
      const nextUrl = `${pathname}?${sp.toString()}`;
      window.history.replaceState(null, "", nextUrl);
      window.dispatchEvent(
        new CustomEvent("forevian:statement-change", { detail: { id } })
      );
      router.replace(nextUrl);
    }
  }

  function afterWizardSaved(newId: string) {
    onSwitchStatement(newId);
    setOpenWizard(false);
    setJustCleared(false);
  }

  /* --------------------------- derived view data -------------------------- */

  const withdrawals = React.useMemo(
    () => transactions.filter((t) => (t.amount ?? 0) < 0),
    [transactions]
  );
  const deposits = React.useMemo(
    () => transactions.filter((t) => (t.amount ?? 0) > 0),
    [transactions]
  );

  const slugForTx = React.useCallback(
    (t: { category?: string; categoryOverride?: string }) => {
      const label = catOf(t);
      const picked = findByNameCI(label) || findBySlug(label);
      return picked?.slug ?? label.toLowerCase().replace(/\s+/g, "-");
    },
    [findByNameCI, findBySlug]
  );

  const categoryCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of withdrawals) {
      const s = slugForTx(t);
      counts[s] = (counts[s] ?? 0) + 1;
    }
    return counts;
  }, [withdrawals, slugForTx]);

  const presentCategorySlugs = React.useMemo(
    () => new Set(Object.keys(categoryCounts)),
    [categoryCounts]
  );

  const uncategorizedCount = categoryCounts["uncategorized"] ?? 0;
  const isFiltered = categoryFilter !== ALL_CATS_SLUG;

  const activeFilterLabel = React.useMemo(() => {
    if (!isFiltered) return "All Categories";
    const found = findBySlug(categoryFilter) || findByNameCI(categoryFilter);
    return found?.name ?? categoryFilter;
  }, [isFiltered, categoryFilter, findBySlug, findByNameCI]);

  const filteredWithdrawals = React.useMemo(() => {
    if (!isFiltered) return withdrawals;
    return withdrawals.filter((t) => slugForTx(t) === categoryFilter);
  }, [withdrawals, isFiltered, categoryFilter, slugForTx]);

  const filteredTotal = React.useMemo(
    () =>
      +filteredWithdrawals
        .reduce((sum, t) => sum + Math.abs(t.amount ?? 0), 0)
        .toFixed(2),
    [filteredWithdrawals]
  );

  const groups = React.useMemo(() => {
    const m = new Map<string, { rows: typeof withdrawals; total: number }>();
    for (const t of filteredWithdrawals) {
      const k = t.date || "";
      const g = m.get(k) ?? { rows: [], total: 0 };
      g.rows.push(t as any);
      g.total += Math.abs(t.amount ?? 0);
      m.set(k, g);
    }
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredWithdrawals]);

  const hasData = (s: any) =>
    (Array.isArray(s?.cachedTx) && s.cachedTx.length > 0) ||
    (Array.isArray(s?.pagesRaw) && s.pagesRaw.length > 0);

  /* --------------------------- category create once ----------------------- */

  const ensureCategoryExists = React.useCallback(
    (name: string) => {
      const label = (name || "").trim();
      if (!label) return;
      const exists =
        categories.some(
          (c: any) => c.name.toLowerCase() === label.toLowerCase()
        ) ||
        categories.some(
          (c: any) =>
            c.slug === (label || "").toLowerCase().replace(/\s+/g, "-")
        );
      if (!exists) {
        setAll([
          ...categories,
          {
            id:
              crypto.randomUUID?.() ??
              `cat-${Math.random().toString(36).slice(2)}`,
            name: label,
            icon: "🗂️",
            color: "#475569",
            hint: "",
            slug: (label || "").toLowerCase().replace(/\s+/g, "-"),
          },
        ]);
      }
    },
    [categories, setAll]
  );

  const stmtTotals = React.useMemo(
    () => calcStatementTotals(transactions ?? []),
    [transactions]
  );

  // Remove the month entirely; then jump to a neighboring month if possible.
  function handleRemoveCompletely() {
    if (!currentId) return;

    try {
      const idx = readIndex();
      if (!idx[currentId]) {
        setWipeOpen(false);
        return;
      }

      const keys = Object.keys(idx).sort(); // YYYY-MM
      const i = keys.indexOf(currentId);
      const nextId =
        (i > 0 ? keys[i - 1] : undefined) ??
        (i >= 0 && i < keys.length - 1 ? keys[i + 1] : undefined) ??
        "";

      removeStatement(currentId);
      setStatements(readIndex());

      if (nextId) {
        setCurrentId(nextId);
        writeCurrentId(nextId);
      } else {
        setCurrentId("");
        writeCurrentId("");
      }

      setTransactions([]);
      setInputs({
        beginningBalance: 0,
        totalDeposits: 0,
        totalWithdrawals: 0,
      } as any);
      setJustCleared(false);
    } finally {
      setWipeOpen(false);
    }
  }

  // Clear the month but keep it selected for re-import (show banner)
  function handleReimportFresh() {
    if (!currentId) return;

    try {
      const idx = readIndex();
      const snap = idx[currentId];
      if (!snap) {
        setWipeOpen(false);
        return;
      }

      const cleared = {
        ...snap,
        cachedTx: [],
        pagesRaw: [],
        inputs: { beginningBalance: 0, totalDeposits: 0, totalWithdrawals: 0 },
        normalizerVersion: 0,
      };
      upsertStatement(cleared);

      setTransactions([]);
      setInputs({
        beginningBalance: 0,
        totalDeposits: 0,
        totalWithdrawals: 0,
      } as any);
      setJustCleared(true);
    } finally {
      setWipeOpen(false);
    }
  }

  /* -------------------------------- render -------------------------------- */

  return (
    <ProtectedRoute>
      <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">Reconciler</h1>

          {/* Per-statement totals (visible immediately) */}
          <div className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5">
            <span className="text-xs text-slate-400">Withdrawals</span>
            <span className="text-sm font-semibold text-rose-300">
              {money(stmtTotals.withdrawals)}
            </span>
            <span className="mx-2 text-slate-700">|</span>
            <span className="text-xs text-slate-400">Deposits</span>
            <span className="text-sm font-semibold text-emerald-300">
              {money(stmtTotals.deposits)}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <StatementSwitcher
              value={currentId}
              onChange={(id) => onSwitchStatement(id)}
              available={Object.values(statements)
                .filter(hasData)
                .sort(
                  (a, b) => a.stmtYear - b.stmtYear || a.stmtMonth - b.stmtMonth
                )
                .map((s) => s.id)}
              showLabel={false}
              size="sm"
              className="w-44 sm:w-56"
            />

            <button
              type="button"
              onClick={() => setOpenRulesMgr(true)}
              className="h-9 px-3 rounded-2xl border text-sm bg-slate-900 border-slate-700 hover:bg-slate-800 cursor-pointer"
              title="Inspect or manage learned category rules"
            >
              Rules
            </button>

            <button
              type="button"
              onClick={() => setWipeOpen(true)}
              className="h-9 px-3 rounded-2xl border text-sm bg-slate-900 border-slate-700 hover:bg-slate-800 cursor-pointer"
              title="Wipe or re-import this statement"
            >
              Reset…
            </button>

            <ToolbarButton onClick={() => setOpenWizard(true)}>
              + New Statement
            </ToolbarButton>
          </div>
        </div>

        {justCleared && (transactions?.length ?? 0) === 0 && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-900/20 p-4">
            <div className="text-sm">
              <span className="font-medium text-amber-200">
                No statement data available.
              </span>{" "}
              Please import this month’s data again.
            </div>
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setOpenWizard(true)}
                className="h-9 px-3 rounded-xl bg-amber-600 text-white text-sm hover:bg-amber-500"
              >
                Open Import Wizard
              </button>
            </div>
          </div>
        )}

        {/* Category filter toolbar */}
        {withdrawals.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <Filter className="h-3.5 w-3.5 text-cyan-400" />
                Category
              </span>

              <CategorySelect
                value={categoryFilter}
                onChange={(slug) => setCategoryFilter(slug)}
                allOption={{
                  slug: ALL_CATS_SLUG,
                  label: "All Categories",
                  count: withdrawals.length,
                }}
                counts={categoryCounts}
                onlySlugs={presentCategorySlugs}
                hideAdd
                searchPlaceholder="Filter categories…"
                className="min-w-[180px]"
              />

              {uncategorizedCount > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setCategoryFilter((prev) =>
                      prev === "uncategorized" ? ALL_CATS_SLUG : "uncategorized"
                    )
                  }
                  className={[
                    "inline-flex items-center gap-1.5 rounded-2xl border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                    categoryFilter === "uncategorized"
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20",
                  ].join(" ")}
                >
                  <span>❓ Uncategorized</span>
                  <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">
                    {uncategorizedCount}
                  </span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  All categorized
                </span>
              )}
            </div>

            {isFiltered && (
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
                <span>
                  Showing{" "}
                  <strong className="text-white">
                    {filteredWithdrawals.length}
                  </strong>{" "}
                  of {withdrawals.length}
                  {" · "}
                  <strong className="text-rose-300">
                    {money(filteredTotal)}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setCategoryFilter(ALL_CATS_SLUG)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Clear
                </button>
              </div>
            )}
          </div>
        )}

        {/* Withdrawals grouped by date */}
        <div className="rounded-2xl border border-slate-700 divide-y divide-slate-800 overflow-x-auto">
          {groups.length === 0 && (
            <div className="p-4 text-sm text-slate-400 flex flex-wrap items-center justify-between gap-2">
              {withdrawals.length === 0 ? (
                <span>No withdrawals yet. Add a statement to get started.</span>
              ) : (
                <>
                  <span>
                    No withdrawals in &ldquo;{activeFilterLabel}&rdquo; for this
                    statement.
                  </span>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter(ALL_CATS_SLUG)}
                    className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
                  >
                    Show all categories
                  </button>
                </>
              )}
            </div>
          )}

          {groups.map(([date, g]) => (
            <div key={date}>
              <div className="w-full flex items-center justify-between px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{date}</span>
                  <span className="text-xs text-slate-400">
                    ({g.rows.length} tx)
                  </span>
                </div>
                <div className="text-sm">
                  Day total:{" "}
                  <span className="font-medium text-rose-400">
                    {money(g.total)}
                  </span>
                </div>
              </div>

              <table className="w-full text-sm">
                <thead className="bg-slate-800/60">
                  <tr>
                    <th className="text-left p-2 w-1/2">Description</th>
                    <th className="text-left p-2">Category</th>
                    {showUserCol && <th className="text-left p-2">User</th>}
                    <th className="text-right p-2">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((t) => (
                    <tr
                      key={t.id}
                      className={`border-t border-slate-800 transition-colors ${
                        flashIds.has(t.id) ? "bg-emerald-900/30" : ""
                      }`}
                    >
                      <td className="p-2">{prettyDesc(t.description)}</td>
                      <td className="p-2">
                        {(() => {
                          const currentLabel = catOf(t);
                          const picked =
                            findByNameCI(currentLabel) ||
                            findBySlug(currentLabel);
                          const currentSlug =
                            picked?.slug ??
                            currentLabel.toLowerCase().replace(/\s+/g, "-");

                          return (
                            <CategorySelect
                              value={currentSlug}
                              onChange={(slug: string) => {
                                const picked =
                                  findBySlug(slug) || findByNameCI(slug);
                                const label = picked?.name ?? currentLabel;

                                ensureCategoryExists(label);

                                // Keys from description (persistent merchant rule + any brand disambiguators)
                                const aliasLabel =
                                  applyAlias(
                                    stripAuthAndCard(t.description || "")
                                  ) ?? "";
                                const phraseKeys = buildDisambiguatorPhrases(
                                  t.description || "",
                                  aliasLabel
                                );
                                const ruleKeys = deriveRuleKeysForEdit(
                                  t.description || "",
                                  aliasLabel,
                                  phraseKeys
                                );

                                // Per-tx override (idempotent)
                                const k = keyForTx(
                                  t.date || "",
                                  t.description || "",
                                  t.amount ?? 0
                                );
                                writeOverride(k, label);

                                if (ruleKeys.length) {
                                  upsertCategoryRules(
                                    ruleKeys,
                                    label,
                                    aliasLabel ? "alias" : "token"
                                  );
                                }

                                // BEFORE map for diff
                                const before = new Map(
                                  transactions.map((r: any) => [r.id, catOf(r)])
                                );

                                // Re-run rules → canon → tag CB
                                const rules = readCatRules();
                                let updated = applyCategoryRulesTo(
                                  rules,
                                  transactions,
                                  applyAlias
                                );
                                updated = withCanonicalCategories(updated, {
                                  isDemo,
                                });
                                updated = tagCashBackLine(updated);

                                // Explicitly set clicked row
                                updated = updated.map((r) =>
                                  r.id === t.id
                                    ? { ...r, categoryOverride: label }
                                    : r
                                );

                                // In-view bulk by merchant tokens; never mix CB vs non-CB
                                // and never clobber explicitly pinned payment-intermediary rows
                                const anchorTokens = merchantTokenSet(
                                  t.description || ""
                                );
                                const anchorIsCB = isCashBackLine(
                                  t.amount ?? 0,
                                  t.description || ""
                                );
                                const overrides = readOverrides();

                                if (anchorTokens.size) {
                                  const allW = updated.filter(
                                    (r) => (r.amount ?? 0) < 0
                                  );
                                  const candidates = allW.filter((r) => {
                                    if (r.id === t.id) return false;
                                    const desc = (r.description || "").trim();
                                    if (!desc) return false;
                                    if (
                                      !anyIntersect(
                                        anchorTokens,
                                        merchantTokenSet(desc)
                                      )
                                    )
                                      return false;
                                    const rIsCB = isCashBackLine(
                                      r.amount ?? 0,
                                      desc
                                    );
                                    if (rIsCB !== anchorIsCB) return false;
                                    if (isPaymentIntermediary(desc)) {
                                      const rk = keyForTx(
                                        r.date || "",
                                        r.description || "",
                                        r.amount ?? 0
                                      );
                                      if (
                                        overrides[rk] &&
                                        overrides[rk] !== label
                                      ) {
                                        return false;
                                      }
                                    }
                                    return true;
                                  });

                                  const MAX_BULK = 24;
                                  const MAX_SHARE = 0.5;
                                  if (
                                    candidates.length <= MAX_BULK &&
                                    candidates.length <=
                                      Math.floor(allW.length * MAX_SHARE)
                                  ) {
                                    const ids = new Set(
                                      candidates.map((r) => r.id)
                                    );
                                    updated = updated.map((r) =>
                                      ids.has(r.id)
                                        ? { ...r, categoryOverride: label }
                                        : r
                                    );
                                  }
                                }

                                // AFTER diff → changed ids
                                const changed = updated.filter(
                                  (r: any) => before.get(r.id) !== catOf(r)
                                );
                                const changedIds = new Set(
                                  changed.map((r: any) => r.id)
                                );

                                setTransactions(updated);

                                // Persist snapshot
                                try {
                                  const idx = readIndex();
                                  const snap = idx[currentId];
                                  if (snap) {
                                    const next: StatementSnapshot = {
                                      ...snap,
                                      cachedTx: updated,
                                      normalizerVersion: Math.max(
                                        NORMALIZER_VERSION,
                                        snap.normalizerVersion ?? 0
                                      ),
                                    };
                                    upsertStatement(next);
                                    setStatements(readIndex());
                                  }
                                } catch {}

                                // Cross-statement bulk (helper internally avoids CB mixing & pinned intermediary overrides)
                                bulkApplyOverrideAcrossAllStatements(
                                  t.description || "",
                                  label,
                                  isDemo,
                                  {
                                    anchorAmount: t.amount ?? 0,
                                    excludeStatementId: currentId,
                                  }
                                );

                                // Visual feedback: highlight + toast
                                if (changedIds.size) {
                                  setFlashIds(changedIds);
                                  setLiveMsg(
                                    `Applied “${label}” to ${
                                      changedIds.size
                                    } transaction${
                                      changedIds.size > 1 ? "s" : ""
                                    } in this view.`
                                  );
                                  window.setTimeout(
                                    () => setFlashIds(new Set()),
                                    1200
                                  );
                                  window.setTimeout(() => setLiveMsg(""), 2500);
                                } else {
                                  setLiveMsg(`Updated to “${label}”.`);
                                  window.setTimeout(() => setLiveMsg(""), 1500);
                                }
                              }}
                            />
                          );
                        })()}
                      </td>

                      {showUserCol && (
                        <td className="p-2">
                          {t.cardLast4
                            ? userFromLast4(t.cardLast4) !== "Unknown"
                              ? userFromLast4(t.cardLast4)
                              : (t.user ?? "Unknown")
                            : (t.user ?? "Joint")}
                        </td>
                      )}
                      <td className="p-2 text-right text-rose-400">
                        {money(Math.abs(t.amount ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        {/* Deposits table */}
        <Panel className="p-4 overflow-x-auto">
          <h3 className="font-semibold mb-3">Deposits</h3>
          {deposits.length === 0 ? (
            <div className="text-sm text-slate-400">No deposits.</div>
          ) : (
            <table className="w-full text-sm min-w-[420px]">
              <thead className="bg-slate-800/60">
                <tr>
                  <th className="text-left p-2 w-20">Date</th>
                  <th className="text-left p-2">Description</th>
                  <th className="text-right p-2">Amount</th>
                </tr>
              </thead>
              <tbody>
                {deposits.map((t) => (
                  <tr key={`dep-${t.id}`} className="border-t border-slate-800">
                    <td className="p-2">{t.date}</td>
                    <td className="p-2">{t.description}</td>
                    <td className="p-2 text-right text-emerald-400">
                      {money(t.amount ?? 0)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-slate-800 font-medium">
                  <td className="p-2" colSpan={2}>
                    Total
                  </td>
                  <td className="p-2 text-right">
                    {money(
                      +deposits
                        .reduce((s, r) => s + (r.amount ?? 0), 0)
                        .toFixed(2)
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      {/* Toast (restored) */}
      <AnimatePresence>
        {liveMsg && (
          <div className="fixed top-4 right-4 z-50 pointer-events-none">
            <motion.div
              key={liveMsg}
              initial={{ opacity: 0, x: 64 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 64 }}
              transition={{
                type: "spring",
                stiffness: 420,
                damping: 32,
                mass: 0.7,
              }}
              className="pointer-events-auto px-3 py-1.5 rounded-lg border border-emerald-500/40
                         bg-emerald-900/40 text-emerald-100 text-sm shadow-lg"
              role="status"
              aria-live="polite"
            >
              {liveMsg}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <WipeStatementDialog
        open={wipeOpen}
        onClose={() => setWipeOpen(false)}
        onRemoveCompletely={handleRemoveCompletely}
        onReimportFresh={handleReimportFresh}
      />

      <CategoryRulesManager
        open={openRulesMgr}
        onClose={() => {
          setOpenRulesMgr(false);
          if (currentIdRef.current) {
            onSwitchStatement(currentIdRef.current);
          }
        }}
      />

      <ImportStatementWizard
        open={openWizard}
        onClose={() => setOpenWizard(false)}
        onDone={afterWizardSaved}
      />
    </ProtectedRoute>
  );
}
