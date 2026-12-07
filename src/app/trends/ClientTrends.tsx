"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { useCategories } from "@/app/providers/CategoriesProvider";
import { readIndex, readCurrentId } from "@/lib/statements";
import { CLOUD_SYNC_EVENT } from "@/lib/householdSync";
import {
  readCatRules,
  applyCategoryRulesTo,
  type TxLike as RulesTxLike,
} from "@/lib/categoryRules";
import { applyAlias } from "@/lib/aliases";
import { catToSlug } from "@/lib/slug";
import {
  MultiCategoryTrendChart,
  MonthlyCashFlowChart,
  type CategoryTrendRow,
  type CashFlowMonthRow,
} from "@/components/charts/TrendCharts";
import CategoryHeatmap, {
  type HeatmapMonth,
} from "@/components/charts/CategoryHeatmap";
import {
  colorForCategory,
  formatMoney,
  formatMoneyCompact,
  isTransferOrDebtCategory,
} from "@/components/charts/chartColors";
import {
  ShoppingCart,
  Utensils,
  Fuel,
  Home,
  Shield,
  Cable,
  MonitorPlay,
  CreditCard,
  ShoppingBag,
  PiggyBank,
  Music,
  Store,
  Sparkles,
  TrendingUp,
  BarChart3,
  AreaChart as AreaChartIcon,
  Grid3X3,
} from "lucide-react";

/* ------------------------ types & utils ------------------------ */

type TxLike = {
  id: string;
  date?: string;
  description?: string;
  amount: number;
  category?: string;
  categoryOverride?: string;
};

type MonthBucket = {
  key: string; // "YYYY-MM"
  year: number;
  month: number; // 1-12
  shortLabel: string; // "Jan"
  fullLabel: string; // "January 2026"
  deposits: number;
  trueSpend: number;
  transfersAndDebt: number;
  spendByCategory: Record<string, number>;
};

function keyFor(y: number, m: number) {
  return `${y.toString().padStart(4, "0")}-${m.toString().padStart(2, "0")}`;
}

function lastDelta(arr: number[]) {
  if (!arr.length) return { last: 0, delta: 0, pct: 0, prev: 0 };
  const last = arr[arr.length - 1] ?? 0;
  const prev = arr.length > 1 ? (arr[arr.length - 2] ?? 0) : 0;
  const delta = last - prev;
  const pct = prev ? (delta / prev) * 100 : last ? 100 : 0;
  return { last, delta, pct, prev };
}

/* ------------------------ icons & accents ------------------------ */

function iconFor(cat: string) {
  const c = cat.toLowerCase();
  if (/grocer/.test(c)) return <ShoppingCart className="h-5 w-5" />;
  if (/fast\s*food|dining|restaurant|coffee|food/.test(c))
    return <Utensils className="h-5 w-5" />;
  if (/gas|fuel/.test(c)) return <Fuel className="h-5 w-5" />;
  if (/housing|mortgage|rent|home/.test(c)) return <Home className="h-5 w-5" />;
  if (/utilities|utility|power|water|internet/.test(c))
    return <Cable className="h-5 w-5" />;
  if (/insurance/.test(c)) return <Shield className="h-5 w-5" />;
  if (
    /subscriptions?|stream|music|video|prime|netflix|disney|hulu|plus/.test(c)
  )
    return <MonitorPlay className="h-5 w-5" />;
  if (/amazon|shopping|household|target|depot|store/.test(c))
    return <ShoppingBag className="h-5 w-5" />;
  if (/debt|loan|credit\s*card/.test(c))
    return <CreditCard className="h-5 w-5" />;
  if (/cash\s*back/.test(c)) return <PiggyBank className="h-5 w-5" />;
  if (/entertainment|movies|cinema/.test(c))
    return <Music className="h-5 w-5" />;
  if (/impulse|misc|uncategorized|other/.test(c))
    return <Sparkles className="h-5 w-5" />;
  return <Store className="h-5 w-5" />;
}

function accentFor(cat: string) {
  const c = cat.toLowerCase();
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

function MiniSpark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  const pts = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * 100;
      const y = 94 - (Math.abs(v) / max) * 84;
      return `${x},${y}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 100 100" className="h-9 w-full overflow-visible">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ------------------------ data assembly ------------------------ */

function buildMonthlyFromStatements(): MonthBucket[] {
  const idx = readIndex();
  const rules = readCatRules();
  const buckets = new Map<string, MonthBucket>();

  for (const s of Object.values(idx) as any[]) {
    const rowsRaw: any[] = Array.isArray(s?.cachedTx) ? s.cachedTx : [];
    if (!rowsRaw.length) continue;

    const prepared: RulesTxLike[] = rowsRaw.map((r) => ({
      id: String(r.id ?? crypto.randomUUID()),
      date: String(r.date ?? ""),
      description: String(r.description ?? ""),
      amount: Number(r.amount ?? 0),
      category: r.category ? String(r.category) : undefined,
      categoryOverride: r.categoryOverride
        ? String(r.categoryOverride)
        : undefined,
    }));

    const applied = applyCategoryRulesTo(
      rules,
      prepared,
      applyAlias
    ) as TxLike[];

    const y = Number(s.stmtYear);
    const m = Number(s.stmtMonth);
    const key = keyFor(y, m);
    const d = new Date(y, (m || 1) - 1, 1);

    const bucket = buckets.get(key) || {
      key,
      year: y,
      month: m,
      shortLabel: d.toLocaleString(undefined, { month: "short" }),
      fullLabel: d.toLocaleString(undefined, {
        month: "long",
        year: "numeric",
      }),
      deposits: 0,
      trueSpend: 0,
      transfersAndDebt: 0,
      spendByCategory: {},
    };

    for (const t of applied) {
      const amt = Number(t.amount ?? 0);
      if (amt > 0) {
        bucket.deposits += amt;
        continue;
      }
      if (amt < 0) {
        const absAmt = Math.abs(amt);
        const ov = (t.categoryOverride ?? "").trim();
        const cat =
          (ov && ov.toLowerCase() !== "uncategorized"
            ? ov
            : (t.category ?? "Uncategorized")
          ).trim() || "Uncategorized";
        bucket.spendByCategory[cat] =
          (bucket.spendByCategory[cat] ?? 0) + absAmt;
        if (isTransferOrDebtCategory(cat)) {
          bucket.transfersAndDebt += absAmt;
        } else {
          bucket.trueSpend += absAmt;
        }
      }
    }
    buckets.set(key, bucket);
  }

  return Array.from(buckets.values()).sort(
    (a, b) => a.year - b.year || a.month - b.month
  );
}

const catName = (c: unknown): string =>
  typeof c === "string"
    ? c
    : (typeof c === "object" && c && (c as any).name) || "";

type ChartMode = "line" | "bar" | "area" | "heatmap";

/* ---------------------------------- page ---------------------------------- */

export default function ClientTrendsPage() {
  const pathname = usePathname();
  const isDemo = pathname?.startsWith("/demo") ?? false;
  const base = isDemo ? "/demo" : "";

  const { categories: sourceCats } = useCategories();
  const [syncTick, setSyncTick] = React.useState(0);
  const [chartMode, setChartMode] = React.useState<ChartMode>("line");
  const [showCashFlow, setShowCashFlow] = React.useState(true);

  React.useEffect(() => {
    if (isDemo) return;
    const onSync = () => setSyncTick((t) => t + 1);
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [isDemo]);

  const allMonths = React.useMemo(
    () => buildMonthlyFromStatements(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncTick]
  );

  const availableYears = React.useMemo(() => {
    const yrs = Array.from(new Set(allMonths.map((m) => m.year))).sort(
      (a, b) => b - a
    );
    return yrs;
  }, [allMonths]);

  const [selectedYear, setSelectedYear] = React.useState<number | null>(null);

  const activeYear = React.useMemo(() => {
    if (selectedYear && availableYears.includes(selectedYear)) {
      return selectedYear;
    }
    const nowId = readCurrentId();
    if (nowId) {
      const [y] = nowId.split("-").map(Number);
      if (y && availableYears.includes(y)) return y;
    }
    return availableYears[0] ?? new Date().getFullYear();
  }, [selectedYear, availableYears]);

  const months = React.useMemo(
    () => allMonths.filter((m) => m.year === activeYear),
    [allMonths, activeYear]
  );

  // Totals per category for the active year (for ranking & presets)
  const yearlyTotalsByCat = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const m of months) {
      for (const [k, v] of Object.entries(m.spendByCategory)) {
        map.set(k, (map.get(k) ?? 0) + v);
      }
    }
    return map;
  }, [months]);

  // All categories present in data or provider
  const allCatsUnion = React.useMemo(() => {
    const set = new Set<string>();
    sourceCats.forEach((c) => {
      const n = catName(c).trim();
      if (n && n.toLowerCase() !== "income/payroll") set.add(n);
    });
    for (const k of yearlyTotalsByCat.keys()) {
      if (k && k.toLowerCase() !== "income/payroll") set.add(k);
    }
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" })
    );
  }, [sourceCats, yearlyTotalsByCat]);

  const topTrueSpendCats = React.useMemo(
    () =>
      Array.from(yearlyTotalsByCat.entries())
        .filter(([k, v]) => v > 0 && !isTransferOrDebtCategory(k))
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k),
    [yearlyTotalsByCat]
  );

  const [cats, setCats] = React.useState<string[]>([]);
  const seededOnce = React.useRef(false);

  // Default selection: top 5 True Spend categories once data hydrates
  React.useEffect(() => {
    if (seededOnce.current) return;
    if (topTrueSpendCats.length > 0) {
      setCats(topTrueSpendCats.slice(0, 5));
      seededOnce.current = true;
    } else if (allCatsUnion.length > 0) {
      setCats(allCatsUnion.slice(0, 4));
      seededOnce.current = true;
    }
  }, [topTrueSpendCats, allCatsUnion]);

  // Cash flow summary & chart rows
  const cashFlowRows = React.useMemo<CashFlowMonthRow[]>(
    () =>
      months.map((m) => ({
        monthKey: m.key,
        monthLabel: m.shortLabel,
        deposits: +m.deposits.toFixed(2),
        trueSpend: +m.trueSpend.toFixed(2),
        transfersAndDebt: +m.transfersAndDebt.toFixed(2),
        net: +(m.deposits - m.trueSpend - m.transfersAndDebt).toFixed(2),
      })),
    [months]
  );

  const yearSummary = React.useMemo(() => {
    const deposits = cashFlowRows.reduce((s, r) => s + r.deposits, 0);
    const trueSpend = cashFlowRows.reduce((s, r) => s + r.trueSpend, 0);
    const transfersAndDebt = cashFlowRows.reduce(
      (s, r) => s + r.transfersAndDebt,
      0
    );
    const net = deposits - trueSpend - transfersAndDebt;
    const avgSpend = months.length ? trueSpend / months.length : 0;
    return { deposits, trueSpend, transfersAndDebt, net, avgSpend };
  }, [cashFlowRows, months.length]);

  // Multi-series Recharts dataset for selected categories
  const trendChartRows = React.useMemo<CategoryTrendRow[]>(() => {
    return months.map((m) => {
      const row: CategoryTrendRow = {
        monthKey: m.key,
        monthLabel: m.shortLabel,
      };
      for (const c of cats) {
        row[c] = +(m.spendByCategory[c] ?? 0).toFixed(2);
      }
      return row;
    });
  }, [months, cats]);

  const heatmapMonths = React.useMemo<HeatmapMonth[]>(
    () =>
      months.map((m) => ({
        id: m.key,
        shortLabel: m.shortLabel,
        fullLabel: m.fullLabel,
        spendByCategory: m.spendByCategory,
      })),
    [months]
  );

  const seriesCards = React.useMemo(() => {
    return cats.map((label, idx) => {
      const y = months.map((m) => m.spendByCategory[label] ?? 0);
      const total = y.reduce((s, v) => s + v, 0);
      const avg = months.length ? total / months.length : 0;
      let peakVal = 0;
      let peakMonth = "";
      months.forEach((m, i) => {
        if (y[i] > peakVal) {
          peakVal = y[i];
          peakMonth = m.shortLabel;
        }
      });
      return {
        label,
        color: colorForCategory(label, idx),
        y,
        total,
        avg,
        peakVal,
        peakMonth,
      };
    });
  }, [months, cats]);

  const applyPreset = (
    preset: "top5" | "food" | "home" | "lifestyle" | "transfers"
  ) => {
    const matchByRx = (rx: RegExp) =>
      allCatsUnion
        .filter((c) => rx.test(c) && (yearlyTotalsByCat.get(c) ?? 0) > 0)
        .sort(
          (a, b) =>
            (yearlyTotalsByCat.get(b) ?? 0) - (yearlyTotalsByCat.get(a) ?? 0)
        )
        .slice(0, 8);

    if (preset === "top5") {
      setCats(topTrueSpendCats.slice(0, 5));
      return;
    }
    if (preset === "food") {
      setCats(matchByRx(/grocer|dining|fast\s*food|starbucks|coffee/i));
      return;
    }
    if (preset === "home") {
      setCats(matchByRx(/rent|mortgage|home|utilit|insurance|vehicle/i));
      return;
    }
    if (preset === "lifestyle") {
      setCats(
        matchByRx(
          /shopping|amazon|subscription|entertainment|travel|hotel|hair|salon|member|gift/i
        )
      );
      return;
    }
    if (preset === "transfers") {
      setCats(matchByRx(/transfer|debt|student\s*loan|loan|allowance/i));
    }
  };

  return (
    <ProtectedRoute>
      <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">Trends</h1>
            <span className="text-xs px-2.5 py-1 rounded-full border border-slate-700 bg-slate-900 text-slate-300">
              {months.length} month{months.length === 1 ? "" : "s"} ·{" "}
              {activeYear}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableYears.length > 1 && (
              <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-0.5 text-xs">
                {availableYears.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedYear(yr)}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                      yr === activeYear
                        ? "bg-cyan-500 text-slate-950 font-semibold"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowCashFlow((v) => !v)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              {showCashFlow ? "Hide Cash Flow" : "Show Cash Flow"}
            </button>
          </div>
        </div>

        {/* Year Cash Flow Summary + Chart */}
        {showCashFlow && months.length > 0 && (
          <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  {activeYear} Cash Flow Overview
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Monthly Deposits, True Spend, Transfers &amp; Debt, and Net
                  Cash Flow
                </p>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5">
                  <span className="text-slate-400">Deposits </span>
                  <strong className="text-emerald-300 tabular-nums">
                    {formatMoneyCompact(yearSummary.deposits)}
                  </strong>
                </div>
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5">
                  <span className="text-slate-400">True Spend </span>
                  <strong className="text-rose-300 tabular-nums">
                    {formatMoneyCompact(yearSummary.trueSpend)}
                  </strong>
                  <span className="text-slate-400">
                    {" "}
                    ({formatMoneyCompact(yearSummary.avgSpend)}/mo)
                  </span>
                </div>
                <div className="rounded-xl border border-purple-500/40 bg-purple-500/10 px-3 py-1.5">
                  <span className="text-slate-400">Transfers/Debt </span>
                  <strong className="text-purple-300 tabular-nums">
                    {formatMoneyCompact(yearSummary.transfersAndDebt)}
                  </strong>
                </div>
                <div
                  className={`rounded-xl border px-3 py-1.5 ${
                    yearSummary.net >= 0
                      ? "border-cyan-500/40 bg-cyan-500/10"
                      : "border-rose-500/40 bg-rose-500/10"
                  }`}
                >
                  <span className="text-slate-400">Net </span>
                  <strong
                    className={`tabular-nums ${
                      yearSummary.net >= 0 ? "text-cyan-200" : "text-rose-300"
                    }`}
                  >
                    {formatMoney(yearSummary.net)}
                  </strong>
                </div>
              </div>
            </div>

            <MonthlyCashFlowChart data={cashFlowRows} height={270} />
          </section>
        )}

        {/* Category Picker + Quick Presets */}
        <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-white">Compare Categories</h3>
              <span className="text-xs text-slate-400">
                ({cats.length}/8 selected)
              </span>
            </div>

            {/* Quick presets */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-400 mr-1">Presets:</span>
              <button
                type="button"
                onClick={() => applyPreset("top5")}
                className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
              >
                Top 5 Spend
              </button>
              <button
                type="button"
                onClick={() => applyPreset("food")}
                className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Food &amp; Dining
              </button>
              <button
                type="button"
                onClick={() => applyPreset("home")}
                className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Home &amp; Bills
              </button>
              <button
                type="button"
                onClick={() => applyPreset("lifestyle")}
                className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Lifestyle
              </button>
              <button
                type="button"
                onClick={() => applyPreset("transfers")}
                className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Transfers &amp; Debt
              </button>
              {cats.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCats([])}
                  className="rounded-xl border border-slate-700 px-2.5 py-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {allCatsUnion.length === 0 ? (
            <div className="text-sm text-slate-400">
              No categories yet. Import a statement to get started.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {allCatsUnion.map((c) => {
                const activeIdx = cats.indexOf(c);
                const active = activeIdx >= 0;
                const dotColor = colorForCategory(
                  c,
                  active ? activeIdx : undefined
                );
                const yt = yearlyTotalsByCat.get(c) ?? 0;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() =>
                      setCats((prev) =>
                        active
                          ? prev.filter((x) => x !== c)
                          : prev.length >= 8
                            ? prev
                            : [...prev, c]
                      )
                    }
                    className={[
                      "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs sm:text-sm transition-colors cursor-pointer",
                      active
                        ? "bg-slate-800 border-cyan-400 text-white font-medium shadow-sm"
                        : yt > 0
                          ? "border-slate-700 text-slate-200 hover:bg-slate-800/80"
                          : "border-slate-800 text-slate-500 hover:text-slate-300 hover:bg-slate-800/40",
                    ].join(" ")}
                  >
                    {active && (
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: dotColor }}
                      />
                    )}
                    <span>{c}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Main Interactive Chart Stage */}
        {chartMode === "heatmap" ? (
          <div className="space-y-3">
            <div className="flex justify-end">
              <ChartModeToggle mode={chartMode} onChange={setChartMode} />
            </div>
            <CategoryHeatmap
              title={
                cats.length > 0
                  ? `${activeYear} Selected Categories Heatmap`
                  : `${activeYear} All Categories Heatmap`
              }
              subtitle="Click any month cell to jump directly to those transactions"
              months={heatmapMonths}
              categories={cats.length > 0 ? cats : allCatsUnion}
              basePath={base}
            />
          </div>
        ) : (
          <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Monthly Category Spend ({activeYear})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Hover any month for exact totals · Switch chart style on the
                  right
                </p>
              </div>
              <ChartModeToggle mode={chartMode} onChange={setChartMode} />
            </div>

            <MultiCategoryTrendChart
              data={trendChartRows}
              categories={cats}
              mode={chartMode}
              height={340}
            />
          </section>
        )}

        {/* Per-category KPI summary cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {seriesCards.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-slate-700 bg-slate-900 p-6 text-sm text-slate-400 text-center">
              Select one or more categories above to see monthly cards and
              stats.
            </div>
          ) : (
            seriesCards.map((s) => {
              const { last, delta, pct } = lastDelta(s.y);
              const up = delta > 0;
              const lastMonth = months[months.length - 1];
              const prevMonth =
                months.length > 1 ? months[months.length - 2] : undefined;
              const accent = accentFor(s.label);
              const href = `${base}/dashboard/category/${encodeURIComponent(
                catToSlug(s.label)
              )}${lastMonth ? `?statement=${encodeURIComponent(lastMonth.key)}` : ""}`;

              return (
                <Link
                  key={s.label}
                  href={href}
                  className="block focus:outline-none group"
                >
                  <div
                    className={[
                      "relative rounded-2xl border bg-slate-900 border-l-4 p-4 h-full",
                      "transition-transform duration-150 will-change-transform",
                      "group-hover:-translate-y-0.5 group-hover:shadow-lg",
                      "bg-gradient-to-br",
                      accent,
                    ].join(" ")}
                  >
                    {/* Header */}
                    <div className="flex items-center gap-3">
                      <div className="h-11 w-11 rounded-xl bg-slate-950/60 border border-slate-700 grid place-items-center shrink-0">
                        {iconFor(s.label)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: s.color }}
                          />
                          <div className="text-sm font-semibold text-white truncate">
                            {s.label}
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {activeYear} YTD:{" "}
                          <strong className="text-white tabular-nums">
                            {formatMoney(s.total)}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Value + sparkline */}
                    <div className="mt-3 grid grid-cols-5 gap-2 items-end">
                      <div className="col-span-3">
                        <div className="text-[11px] text-slate-400">
                          {lastMonth?.shortLabel ?? "Latest"}
                        </div>
                        <div className="text-lg font-semibold text-white tabular-nums">
                          {formatMoney(last)}
                        </div>
                        <div
                          className={[
                            "text-[11px] tabular-nums",
                            up ? "text-rose-300" : "text-emerald-300",
                          ].join(" ")}
                        >
                          {up ? "▲" : "▼"} {formatMoneyCompact(Math.abs(delta))}{" "}
                          ({Math.abs(pct).toFixed(0)}%) vs{" "}
                          {prevMonth?.shortLabel || "prior"}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <MiniSpark values={s.y} color={s.color} />
                      </div>
                    </div>

                    {/* Avg + Peak footer */}
                    <div className="mt-3 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>Avg: {formatMoneyCompact(s.avg)}/mo</span>
                      {s.peakVal > 0 && (
                        <span>
                          Peak: {s.peakMonth} ({formatMoneyCompact(s.peakVal)})
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })
          )}
        </section>
      </div>
    </ProtectedRoute>
  );
}

function ChartModeToggle({
  mode,
  onChange,
}: {
  mode: ChartMode;
  onChange: (m: ChartMode) => void;
}) {
  const opts: Array<{ id: ChartMode; label: string; icon: React.ReactNode }> = [
    { id: "line", label: "Line", icon: <TrendingUp className="h-3.5 w-3.5" /> },
    {
      id: "bar",
      label: "Stacked",
      icon: <BarChart3 className="h-3.5 w-3.5" />,
    },
    {
      id: "area",
      label: "Area",
      icon: <AreaChartIcon className="h-3.5 w-3.5" />,
    },
    {
      id: "heatmap",
      label: "Heatmap",
      icon: <Grid3X3 className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div
      className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5 text-xs"
      role="group"
      aria-label="Trend chart type"
    >
      {opts.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
            mode === o.id
              ? "bg-cyan-500 text-slate-950 font-semibold"
              : "text-slate-300 hover:text-white"
          }`}
        >
          {o.icon}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
