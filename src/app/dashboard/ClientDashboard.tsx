"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useReconcilerSelectors } from "@/app/providers/ReconcilerProvider";
import ProtectedRoute from "@/components/ProtectedRoute";
import StatementSwitcher from "@/components/StatementSwitcher";

import { computeTotals } from "@/lib/metrics";
import { type Period } from "@/lib/period";
import {
  readIndex,
  readCurrentId,
  writeCurrentId,
  type StatementSnapshot,
} from "@/lib/statements";
import { CLOUD_SYNC_EVENT } from "@/lib/householdSync";
import { useSpenders } from "@/lib/spenders";
import {
  useSelectedStatementId,
  useClientSearchParam,
} from "@/lib/useClientSearchParams";
import { useSyncSelectedStatement } from "@/lib/useSyncSelectedStatement";

import { applyCategoryRulesTo, readCatRules } from "@/lib/categoryRules";
import { applyAlias } from "@/lib/aliases";
import { catToSlug } from "@/lib/slug";
import { iconForCategory } from "@/lib/icons";
import {
  User,
  User2,
  Users,
  HelpCircle,
  LayoutGrid,
  PieChart as PieChartIcon,
  Columns2,
} from "lucide-react";
import SpendDonutChart, {
  type DonutDatum,
} from "@/components/charts/SpendDonutChart";
import {
  MonthlyCashFlowChart,
  type CashFlowMonthRow,
} from "@/components/charts/TrendCharts";
import {
  colorForCategory,
  colorForSpender,
  isTransferOrDebtCategory,
} from "@/components/charts/chartColors";

import {
  isBurnEligibleBase,
  computePeriodDays,
  readBurnExclusions,
  txKey,
  readBurnExcludedCats,
  isBurnEligibleWithCats,
  readBurnTargetDaily,
  classifyBurn,
} from "@/lib/burn-utils"; // adjust path if inlined

/* ---------------------------- helpers & hooks ---------------------------- */

function useIsDemo() {
  const p = usePathname();
  return p?.startsWith("/demo") ?? false;
}

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (n: number) => USD.format(n);

const spenderAccent = (who: string) => {
  const w = (who || "").toLowerCase();
  if (w === "husband" || w === "mike" || w === "me")
    return "from-sky-600/20 to-sky-500/5 border-sky-500";
  if (w === "wife" || w === "beth")
    return "from-fuchsia-600/20 to-fuchsia-500/5 border-fuchsia-500";
  if (w === "joint")
    return "from-emerald-600/20 to-emerald-500/5 border-emerald-500";
  return "from-slate-600/20 to-slate-500/5 border-slate-500";
};

const spenderIcon = (who: string, className = "h-6 w-6") => {
  const w = (who || "").toLowerCase();
  if (w === "husband" || w === "mike" || w === "me")
    return <User className={className} />;
  if (w === "wife" || w === "beth") return <User2 className={className} />;
  if (w === "joint") return <Users className={className} />;
  return <HelpCircle className={className} />;
};

const slugSpender = (s: string) => (s || "").toLowerCase();

const kpiAccent = (
  accent: "green" | "red" | "neutral" | "violet" | "amber" = "neutral"
) => {
  switch (accent) {
    case "green":
      return "from-emerald-600/20 to-emerald-500/5 border-emerald-500";
    case "red":
      return "from-rose-600/20 to-rose-500/5 border-rose-500";
    case "violet":
      return "from-violet-600/20 to-violet-500/5 border-violet-500";
    case "amber":
      return "from-amber-600/20 to-amber-500/5 border-amber-500";
    default:
      return "from-slate-600/20 to-slate-500/5 border-slate-500";
  }
};

// lightweight accent util (reuse your category look)
function accentFor(cat: string) {
  const c = (cat || "").toLowerCase();
  if (/grocer/.test(c))
    return "from-emerald-600/20 to-emerald-500/5 border-emerald-500";
  if (/fast\s*food|dining|restaurant/.test(c))
    return "from-orange-600/20 to-orange-500/5 border-orange-500";
  if (/gas|fuel/.test(c))
    return "from-amber-600/20 to-amber-500/5 border-amber-500";
  if (/housing|mortgage|rent/.test(c))
    return "from-cyan-600/20 to-cyan-500/5 border-cyan-500";
  if (/utilities|utility/.test(c))
    return "from-sky-600/20 to-sky-500/5 border-sky-500";
  if (/insurance/.test(c))
    return "from-teal-600/20 to-teal-500/5 border-teal-500";
  if (/subscriptions?/.test(c))
    return "from-violet-600/20 to-violet-500/5 border-violet-500";
  if (/amazon|shopping|household|target|depot|store/.test(c))
    return "from-pink-600/20 to-pink-500/5 border-pink-500";
  if (/debt|loan|credit\s*card/.test(c))
    return "from-rose-600/20 to-rose-500/5 border-rose-500";
  if (/entertainment|movies|cinema/.test(c))
    return "from-fuchsia-600/20 to-fuchsia-500/5 border-fuchsia-500";
  if (/cash\s*back/.test(c))
    return "from-emerald-600/20 to-emerald-500/5 border-emerald-500";
  if (/impulse|misc|uncategorized|other/.test(c))
    return "from-slate-600/20 to-slate-500/5 border-slate-500";
  return "from-rose-600/20 to-rose-500/5 border-rose-500";
}

function hasData(s?: StatementSnapshot) {
  return !!(
    (Array.isArray(s?.cachedTx) && s!.cachedTx.length > 0) ||
    (Array.isArray(s?.pagesRaw) && s!.pagesRaw.length > 0)
  );
}

function pickBestStatementId(
  selectedFromUrl: string | null,
  isDemo: boolean
): string {
  const idx = readIndex();
  if (!isDemo && selectedFromUrl && idx[selectedFromUrl])
    return selectedFromUrl;

  const saved = readCurrentId();
  if (saved && idx[saved]) return saved;

  const sorted = Object.values(idx).sort(
    (a, b) => b.stmtYear - a.stmtYear || b.stmtMonth - a.stmtMonth
  );
  const withData = sorted.filter(hasData);
  return withData[0]?.id || sorted[0]?.id || "";
}

function buildRowsForCurrent(id: string) {
  const idx = readIndex();
  const cur = idx[id];
  if (!cur) return [] as any[];
  const rules = readCatRules();

  // Prefer cachedTx; if none (rare on dashboard), just empty (wizard handles parsing elsewhere)
  const base = Array.isArray(cur.cachedTx) ? cur.cachedTx : [];
  return applyCategoryRulesTo(rules, base, applyAlias);
}

function buildRowsForYTD(id: string) {
  const idx = readIndex();
  const cur = idx[id];
  if (!cur) return [] as any[];
  const rules = readCatRules();

  const rows: any[] = [];
  for (const s of Object.values(idx)) {
    if (!s) continue;
    if (s.stmtYear !== cur.stmtYear) continue;
    if (s.stmtMonth > cur.stmtMonth) continue;
    if (Array.isArray(s.cachedTx)) rows.push(...s.cachedTx);
  }
  return applyCategoryRulesTo(rules, rows, applyAlias);
}

export default function ClientDashboard() {
  useSyncSelectedStatement();

  const isDemo = useIsDemo();
  const base = isDemo ? "/demo" : "";
  const router = useRouter();

  const selectedFromUrl = useSelectedStatementId();
  const [effectiveId, setEffectiveId] = React.useState<string>("");
  const [syncTick, setSyncTick] = React.useState(0);

  React.useEffect(() => {
    if (isDemo) return;
    const onSync = () => setSyncTick((t) => t + 1);
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [isDemo]);

  // Keep inputs in sync for totals calc
  const { inputs, setInputs } = useReconcilerSelectors();

  // Choose an id that actually exists & has data
  React.useEffect(() => {
    const id = pickBestStatementId(selectedFromUrl, isDemo);
    if (!id) return;
    if (id !== effectiveId) setEffectiveId(id);

    // mirror/persist for cross-page cohesion
    if (id !== readCurrentId()) writeCurrentId(id);
    if (!isDemo && typeof window !== "undefined") {
      const u = new URL(window.location.href);
      if (u.searchParams.get("statement") !== id) {
        u.searchParams.set("statement", id);
        router.replace(u.pathname + "?" + u.searchParams.toString());
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFromUrl, isDemo, syncTick]);

  // Sync inputs from the selected statement (for computeTotals' beginning balance)
  React.useEffect(() => {
    if (!effectiveId) return;
    const s = readIndex()[effectiveId];
    if (!s) return;
    setInputs({
      beginningBalance: s.inputs?.beginningBalance ?? 0,
      totalDeposits: s.inputs?.totalDeposits ?? 0,
      totalWithdrawals: s.inputs?.totalWithdrawals ?? 0,
    });
  }, [effectiveId, setInputs, syncTick]);

  const options = React.useMemo(() => {
    const idx = readIndex();
    return Object.values(idx)
      .map((s: any) => ({
        id: s.id,
        label: s.label,
        year: s.stmtYear,
        month: s.stmtMonth,
      }))
      .sort((a, b) => a.year - b.year || a.month - b.month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveId, syncTick]); // light refresh after selection or cloud sync

  const [period, setPeriod] = React.useState<Period>("CURRENT");
  const [viewMode, setViewMode] = React.useState<"cards" | "charts" | "both">(
    "both"
  );
  const [excludeTransfersInCharts, setExcludeTransfersInCharts] =
    React.useState(true);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("forevian.dashboard.viewMode.v1");
      if (saved === "cards" || saved === "charts" || saved === "both") {
        setViewMode(saved);
      }
    } catch {}
  }, []);

  const changeViewMode = (mode: "cards" | "charts" | "both") => {
    setViewMode(mode);
    try {
      localStorage.setItem("forevian.dashboard.viewMode.v1", mode);
    } catch {}
  };

  const viewRows = React.useMemo(() => {
    if (!effectiveId) return [] as any[];
    return period === "YTD"
      ? buildRowsForYTD(effectiveId)
      : buildRowsForCurrent(effectiveId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveId, period, syncTick]);

  // True Spend excludes Transfers, Debt, Cash Back
  const trueSpend = React.useMemo(() => {
    return viewRows
      .filter((r) => r.amount < 0)
      .filter((r) => {
        const cat = (
          r.categoryOverride ??
          r.category ??
          "Uncategorized"
        ).trim();
        return !isTransferOrDebtCategory(cat);
      })
      .reduce((s, r) => s + Math.abs(r.amount), 0);
  }, [viewRows]);

  const cashBack = React.useMemo(
    () =>
      viewRows
        .filter(
          (r) =>
            ((r.categoryOverride ?? r.category) || "").trim().toLowerCase() ===
            "cash back"
        )
        .reduce((s, r) => s + Math.abs(r.amount < 0 ? r.amount : 0), 0),
    [viewRows]
  );

  const { map: spenderMap } = useSpenders();

  // Spender mapping (live household card labels with legacy fallback)
  const CARD_TO_SPENDER = React.useMemo<Record<string, string>>(
    () => ({ "5280": "Mike", "0161": "Beth", ...spenderMap }),
    [spenderMap]
  );

  const bySpender = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of viewRows) {
      if (r.amount >= 0) continue;
      const mapped = r.cardLast4 ? CARD_TO_SPENDER[r.cardLast4] : undefined;
      const explicit = (r.user || "").trim();
      const who =
        mapped ||
        (explicit && explicit !== "Unknown" ? explicit : undefined) ||
        "Joint";
      map[who] = (map[who] ?? 0) + Math.abs(r.amount);
    }
    return map;
  }, [viewRows, CARD_TO_SPENDER]);

  const allCats = React.useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of viewRows) {
      if (r.amount >= 0) continue;
      const cat = (r.categoryOverride ?? r.category ?? "Uncategorized").trim();
      m[cat] = (m[cat] ?? 0) + Math.abs(r.amount);
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [viewRows]);

  const topCats = React.useMemo(() => allCats.slice(0, 10), [allCats]);

  const categoryDonutData = React.useMemo<DonutDatum[]>(() => {
    return allCats
      .filter(([cat]) =>
        excludeTransfersInCharts ? !isTransferOrDebtCategory(cat) : true
      )
      .map(([cat, amt], idx) => ({
        name: cat,
        value: +amt.toFixed(2),
        color: colorForCategory(cat, idx),
        href: `${base}/dashboard/category/${encodeURIComponent(catToSlug(cat))}${
          effectiveId ? `?statement=${effectiveId}` : ""
        }`,
      }));
  }, [allCats, excludeTransfersInCharts, base, effectiveId]);

  const spenderDonutData = React.useMemo<DonutDatum[]>(() => {
    return Object.entries(bySpender)
      .sort((a, b) => b[1] - a[1])
      .map(([who, amt], idx) => ({
        name: who,
        value: +amt.toFixed(2),
        color: colorForSpender(who, idx),
        href: `${base}/dashboard/spender/${encodeURIComponent(slugSpender(who))}${
          !isDemo && effectiveId ? `?statement=${effectiveId}` : ""
        }`,
      }));
  }, [bySpender, base, isDemo, effectiveId]);

  // Monthly cash flow for the selected statement's year (for Charts view)
  const monthlyCashFlow = React.useMemo<CashFlowMonthRow[]>(() => {
    if (!effectiveId) return [];
    const idx = readIndex();
    const cur = idx[effectiveId];
    if (!cur) return [];
    const rules = readCatRules();
    const yearStmts = Object.values(idx)
      .filter((s) => s && s.stmtYear === cur.stmtYear && hasData(s))
      .sort((a, b) => a.stmtMonth - b.stmtMonth);

    return yearStmts.map((s) => {
      const rows = applyCategoryRulesTo(
        rules,
        Array.isArray(s.cachedTx) ? s.cachedTx : [],
        applyAlias
      );
      let deposits = 0;
      let trueSpendMo = 0;
      let transfersAndDebt = 0;
      for (const r of rows) {
        const amt = Number(r.amount ?? 0);
        if (amt > 0) {
          deposits += amt;
        } else if (amt < 0) {
          const cat = (
            r.categoryOverride ??
            r.category ??
            "Uncategorized"
          ).trim();
          if (isTransferOrDebtCategory(cat)) {
            transfersAndDebt += Math.abs(amt);
          } else {
            trueSpendMo += Math.abs(amt);
          }
        }
      }
      const d = new Date(s.stmtYear, (s.stmtMonth || 1) - 1, 1);
      const monthLabel = d.toLocaleString(undefined, { month: "short" });
      return {
        monthKey: s.id,
        monthLabel,
        deposits: +deposits.toFixed(2),
        trueSpend: +trueSpendMo.toFixed(2),
        transfersAndDebt: +transfersAndDebt.toFixed(2),
        net: +(deposits - trueSpendMo - transfersAndDebt).toFixed(2),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveId, syncTick]);

  const totals = React.useMemo(
    () =>
      computeTotals(
        viewRows,
        period === "YTD" ? 0 : (inputs.beginningBalance ?? 0)
      ),
    [viewRows, inputs, period]
  );

  // find current statement meta for days calc
  const viewMeta = React.useMemo(() => {
    if (!effectiveId) return undefined;
    return readIndex()[effectiveId];
  }, [effectiveId]);

  const periodDays = React.useMemo(() => {
    if (!viewMeta) return 30;
    return computePeriodDays(viewMeta.stmtYear, viewMeta.stmtMonth, period);
  }, [viewMeta, period]);

  const incomePerDay = React.useMemo(() => {
    // Household income/day from computeTotals (already respects CURRENT/YTD scope)
    return periodDays ? (totals.income ?? 0) / periodDays : 0;
  }, [totals.income, periodDays]);

  // Helper aligned with bySpender so Joint/Me/Beth burn matches cards
  const whoForRow = React.useCallback(
    (r: any): string => {
      const last4 = typeof r.cardLast4 === "string" ? r.cardLast4 : undefined;
      if (last4 && CARD_TO_SPENDER[last4]) return CARD_TO_SPENDER[last4];
      const explicit = (r.user || "").trim();
      if (explicit && explicit !== "Unknown") return explicit;
      return "Joint";
    },
    [CARD_TO_SPENDER]
  );

  // Burn totals per spender, honoring local exclusions
  const burnBySpender = React.useMemo(() => {
    const map: Record<string, number> = {};
    const catCache = new Map<string, Set<string>>();
    const txCache = new Map<string, Set<string>>();

    for (const r of viewRows) {
      if (r.amount >= 0) continue;
      const who = whoForRow(r);

      if (!catCache.has(who))
        catCache.set(who, readBurnExcludedCats(who, effectiveId || "", period));
      if (!txCache.has(who))
        txCache.set(who, readBurnExclusions(who, effectiveId || "", period));

      const cats = catCache.get(who)!;
      const txs = txCache.get(who)!;

      if (!isBurnEligibleWithCats(r, cats)) continue;
      if (txs.has(txKey(r))) continue;

      map[who] = (map[who] ?? 0) + Math.abs(r.amount);
    }
    return map;
  }, [viewRows, whoForRow, effectiveId, period]);

  return (
    <ProtectedRoute>
      <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-6">
        {/* Header row */}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">Dashboard</h1>

          {effectiveId && (
            <StatementSwitcher
              // keep the switcher in agreement with our chosen id
              // (works with/without value/onChange in your current implementation)
              value={effectiveId}
              onChange={(id: string) => setEffectiveId(id)}
              available={options.length ? options.map((o) => o.id) : undefined}
              showLabel={false}
              size="sm"
              className="w-44 sm:w-56"
            />
          )}

          <div className="ml-auto flex flex-wrap items-center gap-3">
            {/* View mode switcher */}
            <div
              className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-0.5 text-xs"
              role="group"
              aria-label="Dashboard view mode"
            >
              <button
                type="button"
                onClick={() => changeViewMode("cards")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  viewMode === "cards"
                    ? "bg-cyan-500 text-slate-950 font-semibold"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Cards
              </button>
              <button
                type="button"
                onClick={() => changeViewMode("charts")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  viewMode === "charts"
                    ? "bg-cyan-500 text-slate-950 font-semibold"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <PieChartIcon className="h-3.5 w-3.5" />
                Charts
              </button>
              <button
                type="button"
                onClick={() => changeViewMode("both")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  viewMode === "both"
                    ? "bg-cyan-500 text-slate-950 font-semibold"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                Both
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-300">Period:</span>
              <div className="inline-flex rounded-lg border border-slate-700 overflow-hidden">
                <button
                  type="button"
                  className={`px-3 py-1 text-sm cursor-pointer ${
                    period === "CURRENT"
                      ? "bg-emerald-600 text-white"
                      : "hover:bg-slate-900"
                  }`}
                  onClick={() => setPeriod("CURRENT")}
                >
                  Current
                </button>
                <button
                  type="button"
                  className={`px-3 py-1 text-sm cursor-pointer ${
                    period === "YTD"
                      ? "bg-emerald-600 text-white"
                      : "hover:bg-slate-900"
                  }`}
                  onClick={() => setPeriod("YTD")}
                >
                  YTD
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Top KPI row: Deposits | Net | True Spend | Cash Back */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <KpiCard
            label="Deposits"
            value={money(totals.income)}
            accent="green"
          />
          <KpiCard
            label="Net"
            value={money(totals.net)}
            accent={totals.net >= 0 ? "green" : "red"}
            hint="Deposits minus all outflows"
          />
          <KpiCard
            label="True Spend"
            value={money(trueSpend)}
            accent="red"
            hint="Excludes Transfers, Debt, Cash Back"
          />
          <KpiCard label="Cash Back" value={money(cashBack)} accent="green" />
        </section>

        {/* Interactive Charts Section */}
        {(viewMode === "charts" || viewMode === "both") && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7">
                <SpendDonutChart
                  title="Spending by Category"
                  subtitle={
                    excludeTransfersInCharts
                      ? "True spend only (excludes Transfers, Debt & Cash Back)"
                      : "All expense categories including Transfers & Debt"
                  }
                  data={categoryDonutData}
                  maxSlices={10}
                  headerRight={
                    <button
                      type="button"
                      onClick={() => setExcludeTransfersInCharts((v) => !v)}
                      className={`rounded-xl border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                        excludeTransfersInCharts
                          ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-200"
                          : "border-slate-700 bg-slate-950/60 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {excludeTransfersInCharts
                        ? "True Spend"
                        : "Include Transfers"}
                    </button>
                  }
                />
              </div>

              <div className="lg:col-span-5">
                <SpendDonutChart
                  title="Spend by Spender"
                  subtitle="Share of outflows by card / account holder"
                  data={spenderDonutData}
                  maxSlices={6}
                />
              </div>
            </div>

            {monthlyCashFlow.length > 1 && (
              <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5">
                <div className="mb-3">
                  <h3 className="text-base font-semibold text-white">
                    {viewMeta?.stmtYear ?? ""} Monthly Cash Flow
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Deposits vs. True Spend vs. Transfers &amp; Debt across
                    imported months
                  </p>
                </div>
                <MonthlyCashFlowChart data={monthlyCashFlow} height={280} />
              </section>
            )}
          </div>
        )}

        {/* Original Cards View */}
        {(viewMode === "cards" || viewMode === "both") && (
          <>
            {/* Spend by Spender */}
            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-4">
              <h3 className="font-semibold mb-2">Spend by Spender</h3>

              {Object.keys(bySpender).length === 0 ? (
                <div className="text-sm text-slate-400">
                  No spenders in this scope.
                </div>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                  {Object.entries(bySpender)
                    .sort((a, b) => b[1] - a[1])
                    .map(([who, amt]) => {
                      const accent = spenderAccent(who);
                      const href = `${base}/dashboard/spender/${encodeURIComponent(
                        slugSpender(who)
                      )}${
                        !isDemo && effectiveId
                          ? `?statement=${effectiveId}`
                          : ""
                      }`;
                      return (
                        <li key={who} className="group">
                          <Link
                            href={href}
                            className="block focus:outline-none"
                          >
                            <div
                              className={`relative rounded-2xl border bg-slate-900 border-l-4 p-4
                    transition-transform duration-150 will-change-transform
                    group-hover:-translate-y-0.5 group-hover:shadow-lg
                    bg-gradient-to-br ${accent}`}
                            >
                              <div className="flex items-center gap-3">
                                <div className="h-14 w-14 rounded-xl bg-slate-950/60 border border-slate-700 flex items-center justify-center shrink-0">
                                  {spenderIcon(who)}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-base font-semibold text-white truncate">
                                    {who}
                                  </div>
                                  <div className="text-lg sm:text-xl font-semibold">
                                    {money(amt)}
                                  </div>

                                  {/* Daily burn */}
                                  {periodDays > 0 && (
                                    <BurnBadge
                                      who={who}
                                      burnPerDay={
                                        (burnBySpender[who] ?? 0) / periodDays
                                      }
                                      incomePerDay={incomePerDay}
                                    />
                                  )}
                                </div>
                              </div>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                </ul>
              )}
            </section>

            {/* Top Categories */}
            <section>
              <h3 className="font-semibold mb-2">Top Categories (Expenses)</h3>
              {topCats.length === 0 ? (
                <div className="rounded-2xl border border-slate-700 bg-slate-900 p-6 text-sm text-slate-400">
                  No expense categories for this scope.
                </div>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                  {topCats.map(([cat, amt]) => {
                    const accent = accentFor(cat);
                    const href = `${base}/dashboard/category/${encodeURIComponent(
                      catToSlug(cat)
                    )}${effectiveId ? `?statement=${effectiveId}` : ""}`;
                    return (
                      <li key={cat} className="group">
                        <Link href={href} className="block focus:outline-none">
                          <div
                            className={`relative rounded-2xl border bg-slate-900 border-l-4 p-4
                  transition-transform duration-150 will-change-transform
                  group-hover:-translate-y-0.5 group-hover:shadow-lg
                  bg-gradient-to-br ${accent}`}
                          >
                            <div className="flex items-center gap-3">
                              <div className="h-14 w-14 rounded-xl bg-slate-950/60 border border-slate-700 flex items-center justify-center shrink-0">
                                {iconForCategory(cat, "h-6 w-6")}
                              </div>
                              <div className="min-w-0">
                                <div className="text-base font-semibold text-white truncate">
                                  {cat}
                                </div>
                                <div className="text-lg sm:text-xl font-semibold">
                                  {money(amt)}
                                </div>
                              </div>
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}

/* ------------------------------ UI elements ------------------------------ */

function KpiCard({
  label,
  value,
  hint,
  accent = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: "green" | "red" | "neutral" | "violet" | "amber";
}) {
  return (
    <div
      className={`rounded-2xl border border-l-4 p-4
                  bg-slate-900 bg-gradient-to-br ${kpiAccent(accent)}`}
    >
      <div className="text-sm text-slate-300">{label}</div>
      <div className="text-xl sm:text-2xl font-semibold mt-0.5">{value}</div>
      {hint && <div className="text-xs text-slate-300/80 mt-1">{hint}</div>}
    </div>
  );
}

function burnGlowClass(band: "ok" | "warn" | "hot") {
  if (band === "ok")
    return "bg-emerald-900/30 border-emerald-500 ring-1 ring-emerald-400/40 shadow-[0_0_32px_rgba(16,185,129,0.25)]";
  if (band === "warn")
    return "bg-amber-900/30 border-amber-500 ring-1 ring-amber-400/40 shadow-[0_0_40px_rgba(245,158,11,0.28)]";
  return "bg-rose-900/30 border-rose-500 ring-1 ring-rose-400/50 shadow-[0_0_52px_rgba(244,63,94,0.35)]";
}

function BurnBadge({
  who,
  burnPerDay,
  incomePerDay,
}: {
  who: string;
  burnPerDay: number;
  incomePerDay: number;
}) {
  const customTarget = readBurnTargetDaily(who);
  const band = classifyBurn(burnPerDay, incomePerDay, customTarget);
  const money = (n: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(n);

  return (
    <div
      className={[
        "mt-2 rounded-xl border px-3 py-2",
        "inline-flex items-center gap-2",
        "transition-shadow duration-200",
        burnGlowClass(band),
      ].join(" ")}
      title={
        customTarget
          ? `Daily Burn vs your target (${money(customTarget)}/day)`
          : `Daily Burn vs 30% of income/day`
      }
    >
      <span className="text-xs uppercase tracking-wide opacity-80">Burn</span>
      <span className="font-semibold">{money(burnPerDay)}/day</span>
      <span
        className={
          band === "ok"
            ? "text-emerald-300 text-xs"
            : band === "warn"
              ? "text-amber-300 text-xs"
              : "text-rose-300 text-xs"
        }
      >
        {band === "ok" ? "OK" : band === "warn" ? "Medium" : "High"}
      </span>
    </div>
  );
}
