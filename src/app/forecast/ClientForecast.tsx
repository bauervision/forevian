"use client";

import React from "react";
import ProtectedRoute from "@/components/ProtectedRoute";
import { readIndex, readCurrentId } from "@/lib/statements";
import { readCatRules, applyCategoryRulesTo } from "@/lib/categoryRules";
import { applyAlias } from "@/lib/aliases";
import { CLOUD_SYNC_EVENT } from "@/lib/householdSync";
import {
  buildForecastBaseline,
  evaluateScenario,
  customIncomeMonthly,
  type CustomIncomeSource,
  type ForecastStatement,
  type ScenarioInput,
} from "@/lib/forecast/engine";
import {
  BeforeAfterComparisonChart,
  RunwayProjectionChart,
} from "@/components/charts/ForecastCharts";
import CompoundPlayground from "./CompoundPlayground";
import {
  colorForCategory,
  formatMoney,
  formatMoneyCompact,
} from "@/components/charts/chartColors";
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pencil,
  PiggyBank,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";

const LS_LABELS = "forevian.forecast.sourceLabels.v1";
const LS_SCENARIOS = "forevian.forecast.savedScenarios.v1";

type SavedScenario = {
  id: string;
  name: string;
  createdAt: number;
  input: ScenarioInput;
};

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function ClientForecast() {
  const [syncTick, setSyncTick] = React.useState(0);

  React.useEffect(() => {
    const onSync = () => setSyncTick((t) => t + 1);
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, []);

  // Load all statements with current rules applied
  const statements = React.useMemo<ForecastStatement[]>(() => {
    const idx = readIndex();
    const rules = readCatRules();
    return Object.values(idx)
      .filter((s) => s && Array.isArray(s.cachedTx) && s.cachedTx.length > 0)
      .map((s) => ({
        id: s.id,
        stmtYear: s.stmtYear,
        stmtMonth: s.stmtMonth,
        label: s.label,
        cachedTx: applyCategoryRulesTo(rules, s.cachedTx ?? [], applyAlias),
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncTick]);

  const availableYears = React.useMemo(
    () =>
      Array.from(new Set(statements.map((s) => s.stmtYear))).sort(
        (a, b) => b - a
      ),
    [statements]
  );

  const [selectedYear, setSelectedYear] = React.useState<number | null>(null);

  const activeYear = React.useMemo(() => {
    if (selectedYear && availableYears.includes(selectedYear)) {
      return selectedYear;
    }
    const curId = readCurrentId();
    if (curId) {
      const [y] = curId.split("-").map(Number);
      if (y && availableYears.includes(y)) return y;
    }
    return availableYears[0] ?? new Date().getFullYear();
  }, [selectedYear, availableYears]);

  const baseline = React.useMemo(
    () => buildForecastBaseline(statements, activeYear),
    [statements, activeYear]
  );

  // User-customized display names for detected income sources (e.g. "Job 1", "Job 2", "Job 3")
  const [sourceLabels, setSourceLabels] = React.useState<
    Record<string, string>
  >({});
  const [editingLabelId, setEditingLabelId] = React.useState<string | null>(
    null
  );
  const [labelDraft, setLabelDraft] = React.useState("");

  // Saved scenarios
  const [savedScenarios, setSavedScenarios] = React.useState<SavedScenario[]>(
    []
  );
  const [scenarioNameDraft, setScenarioNameDraft] = React.useState("");
  const [showSaveForm, setShowSaveForm] = React.useState(false);

  // Scenario state
  const [enabledSources, setEnabledSources] = React.useState<
    Record<string, boolean>
  >({});
  const [sourceScalePct, setSourceScalePct] = React.useState<
    Record<string, number>
  >({});
  const [includeOtherDeposits, setIncludeOtherDeposits] = React.useState(false);
  const [customIncomes, setCustomIncomes] = React.useState<
    CustomIncomeSource[]
  >([]);
  const [categoryScalePct, setCategoryScalePct] = React.useState<
    Record<string, number>
  >({});
  const [monthlySavingsGoal, setMonthlySavingsGoal] = React.useState<number>(0);
  const [startingReserve, setStartingReserve] = React.useState<number>(0);

  // New custom income form
  const [newIncLabel, setNewIncLabel] = React.useState("");
  const [newIncAmount, setNewIncAmount] = React.useState("");
  const [newIncCadence, setNewIncCadence] =
    React.useState<CustomIncomeSource["cadence"]>("monthly");

  // UI toggles
  const [activeTab, setActiveTab] = React.useState<"whatif" | "compound">(
    "whatif"
  );
  const [showFixedBills, setShowFixedBills] = React.useState(false);
  const [activeScenarioName, setActiveScenarioName] =
    React.useState<string>("Custom Scenario");

  React.useEffect(() => {
    setSourceLabels(readJson<Record<string, string>>(LS_LABELS, {}));
    setSavedScenarios(readJson<SavedScenario[]>(LS_SCENARIOS, []));
  }, []);

  const displayLabel = React.useCallback(
    (id: string, fallback: string) =>
      (sourceLabels[id] && sourceLabels[id].trim()) || fallback,
    [sourceLabels]
  );

  const commitSourceLabel = (id: string) => {
    const clean = labelDraft.trim();
    setSourceLabels((prev) => {
      const next = { ...prev };
      if (clean) next[id] = clean;
      else delete next[id];
      try {
        localStorage.setItem(LS_LABELS, JSON.stringify(next));
      } catch {}
      return next;
    });
    setEditingLabelId(null);
    setLabelDraft("");
  };

  const scenarioInput = React.useMemo<ScenarioInput>(
    () => ({
      enabledSources,
      sourceScalePct,
      includeOtherDeposits,
      customIncomes,
      categoryScalePct,
      monthlySavingsGoal,
      startingReserve,
    }),
    [
      enabledSources,
      sourceScalePct,
      includeOtherDeposits,
      customIncomes,
      categoryScalePct,
      monthlySavingsGoal,
      startingReserve,
    ]
  );

  const result = React.useMemo(
    () => evaluateScenario(baseline, scenarioInput),
    [baseline, scenarioInput]
  );

  // Automatic "What if I drop 1 source?" preview cards
  const dropOnePreviews = React.useMemo(() => {
    if (baseline.incomeSources.length < 2) return [];
    return baseline.incomeSources.map((src) => {
      const simInput: ScenarioInput = {
        enabledSources: { [src.id]: false },
        sourceScalePct: {},
        includeOtherDeposits,
        customIncomes: [],
        categoryScalePct,
        monthlySavingsGoal,
        startingReserve,
      };
      const res = evaluateScenario(baseline, simInput);
      return { src, res };
    });
  }, [
    baseline,
    includeOtherDeposits,
    categoryScalePct,
    monthlySavingsGoal,
    startingReserve,
  ]);

  const variableCats = React.useMemo(
    () => baseline.categories.filter((c) => c.group === "variable"),
    [baseline.categories]
  );
  const fixedCats = React.useMemo(
    () => baseline.categories.filter((c) => c.group === "fixed"),
    [baseline.categories]
  );

  const baselineLivingSpend =
    baseline.baselineFixedMonthly + baseline.baselineVariableMonthly;
  const baselineIncome = includeOtherDeposits
    ? baseline.baselineMonthlyAllDeposits
    : baseline.baselineMonthlyIncome;
  const baselineSurplus = baselineIncome - baselineLivingSpend;

  const isModified =
    Object.values(enabledSources).some((v) => v === false) ||
    Object.values(sourceScalePct).some((v) => v !== 100) ||
    customIncomes.some((c) => c.enabled && c.amount > 0) ||
    Object.values(categoryScalePct).some((v) => v !== 100);

  function resetAll() {
    setEnabledSources({});
    setSourceScalePct({});
    setCustomIncomes([]);
    setCategoryScalePct({});
    setMonthlySavingsGoal(0);
    setActiveScenarioName("Baseline");
  }

  function simulateDropOne(sourceId: string, label: string) {
    setEnabledSources({ [sourceId]: false });
    setSourceScalePct({});
    setCustomIncomes([]);
    setActiveScenarioName(`Without ${label}`);
  }

  function addCustomIncome(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(newIncAmount.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(amt) || amt <= 0) return;
    const item: CustomIncomeSource = {
      id: `custom_${Date.now()}`,
      label: newIncLabel.trim() || "New Income Source",
      amount: amt,
      cadence: newIncCadence,
      enabled: true,
    };
    setCustomIncomes((prev) => [...prev, item]);
    setNewIncLabel("");
    setNewIncAmount("");
    setActiveScenarioName("Custom Scenario");
  }

  function trimCategoriesByRx(rx: RegExp, pctKeep: number) {
    setCategoryScalePct((prev) => {
      const next = { ...prev };
      for (const c of variableCats) {
        if (rx.test(c.category)) {
          next[c.category] = pctKeep;
        }
      }
      return next;
    });
    setActiveScenarioName("Custom Scenario");
  }

  function applySuggestedTrims() {
    setCategoryScalePct((prev) => {
      const next = { ...prev };
      for (const sug of result.trimSuggestions) {
        const currentPct = next[sug.category] ?? 100;
        next[sug.category] = Math.max(
          0,
          Math.round(currentPct * (1 - sug.suggestedTrimPct / 100))
        );
      }
      return next;
    });
  }

  function saveCurrentScenario(e: React.FormEvent) {
    e.preventDefault();
    const name = scenarioNameDraft.trim();
    if (!name) return;
    const entry: SavedScenario = {
      id: `scen_${Date.now()}`,
      name,
      createdAt: Date.now(),
      input: scenarioInput,
    };
    setSavedScenarios((prev) => {
      const next = [entry, ...prev].slice(0, 12);
      try {
        localStorage.setItem(LS_SCENARIOS, JSON.stringify(next));
      } catch {}
      return next;
    });
    setActiveScenarioName(name);
    setScenarioNameDraft("");
    setShowSaveForm(false);
  }

  function loadScenario(s: SavedScenario) {
    setEnabledSources(s.input.enabledSources ?? {});
    setSourceScalePct(s.input.sourceScalePct ?? {});
    setIncludeOtherDeposits(!!s.input.includeOtherDeposits);
    setCustomIncomes(s.input.customIncomes ?? []);
    setCategoryScalePct(s.input.categoryScalePct ?? {});
    setMonthlySavingsGoal(s.input.monthlySavingsGoal ?? 0);
    setStartingReserve(s.input.startingReserve ?? 0);
    setActiveScenarioName(s.name);
  }

  function deleteScenario(id: string) {
    setSavedScenarios((prev) => {
      const next = prev.filter((s) => s.id !== id);
      try {
        localStorage.setItem(LS_SCENARIOS, JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  const verdictStyles =
    result.verdict === "comfortable"
      ? "border-emerald-500/60 bg-emerald-950/35 text-emerald-100"
      : result.verdict === "tight"
        ? "border-amber-500/60 bg-amber-950/35 text-amber-100"
        : "border-rose-500/60 bg-rose-950/35 text-rose-100";

  const VerdictIcon =
    result.verdict === "comfortable"
      ? CheckCircle2
      : result.verdict === "tight"
        ? AlertTriangle
        : XCircle;

  return (
    <ProtectedRoute>
      <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-white">
                Forecast &amp; What-If Simulator
              </h1>
              <span className="text-xs px-2.5 py-1 rounded-full border border-slate-700 bg-slate-900 text-slate-300">
                Based on {baseline.monthCount} mo
                {baseline.monthCount === 1 ? "" : "s"} of {activeYear}
              </span>
              {isModified && (
                <span className="text-xs px-2.5 py-1 rounded-full border border-cyan-500/50 bg-cyan-500/15 text-cyan-200 font-medium">
                  {activeScenarioName}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Toggle income sources on/off, add hypothetical roles, and adjust
              category spend to model real-life changes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableYears.length > 1 && (
              <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-0.5 text-xs">
                {availableYears.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedYear(yr)}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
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

            {activeTab === "whatif" && (
              <>
                <button
                  type="button"
                  onClick={() => setShowSaveForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/50 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  Save Scenario
                </button>

                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              </>
            )}
          </div>
        </div>

        {/* Workspace Tab Switcher */}
        <div
          className="inline-flex flex-wrap rounded-2xl border border-slate-700 bg-slate-900 p-1 gap-1"
          role="tablist"
          aria-label="Forecast tools"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "whatif"}
            onClick={() => setActiveTab("whatif")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              activeTab === "whatif"
                ? "bg-cyan-500 text-slate-950 font-semibold shadow-sm"
                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Income &amp; Budget What-If
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "compound"}
            onClick={() => setActiveTab("compound")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              activeTab === "compound"
                ? "bg-emerald-500 text-slate-950 font-semibold shadow-sm"
                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
            }`}
          >
            <PiggyBank className="h-4 w-4" />
            Compound Growth Playground
          </button>
        </div>

        {/* Compound Growth Playground Tab */}
        {activeTab === "compound" && (
          <CompoundPlayground
            incomeSources={baseline.incomeSources}
            displaySourceLabel={displayLabel}
            whatIfMonthlySurplus={result.monthlySurplus}
          />
        )}

        {/* Save Scenario Form + Saved Pills (What-If Tab) */}
        {activeTab === "whatif" &&
          (showSaveForm || savedScenarios.length > 0) && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-3">
              {showSaveForm && (
                <form
                  onSubmit={saveCurrentScenario}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={scenarioNameDraft}
                    onChange={(e) => setScenarioNameDraft(e.target.value)}
                    placeholder='Name this scenario (e.g. "2 Jobs + Trim Dining 25%")'
                    className="flex-1 min-w-[220px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              )}

              {savedScenarios.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-400">Saved plans:</span>
                  {savedScenarios.map((s) => (
                    <div
                      key={s.id}
                      className="inline-flex items-center rounded-xl border border-slate-700 bg-slate-950/70 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => loadScenario(s)}
                        className="px-2.5 py-1 text-slate-200 hover:bg-slate-800 hover:text-cyan-300 cursor-pointer"
                      >
                        {s.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteScenario(s.id)}
                        aria-label={`Delete scenario ${s.name}`}
                        className="px-1.5 py-1 text-slate-500 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        {activeTab === "whatif" &&
          (statements.length === 0 ? (
            <div className="rounded-2xl border border-slate-700 bg-slate-900 p-8 text-center text-sm text-slate-400">
              Import at least one bank statement in the Reconciler to power
              income and spending forecasts.
            </div>
          ) : (
            <>
              {/* Verdict Banner */}
              <section
                className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${verdictStyles}`}
              >
                <div className="flex items-start gap-3">
                  <VerdictIcon className="h-5 w-5 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-sm sm:text-base">
                      {result.verdictTitle}
                    </div>
                    <p className="text-xs opacity-90 mt-0.5">
                      {result.verdictDetail}
                    </p>
                  </div>
                </div>

                {result.verdict !== "comfortable" &&
                  result.trimSuggestions.length > 0 && (
                    <button
                      type="button"
                      onClick={applySuggestedTrims}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/40 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Try -25% on Top 3 Variable (
                      {formatMoneyCompact(
                        result.trimSuggestions.reduce(
                          (s, t) => s + t.monthlySavings,
                          0
                        )
                      )}
                      /mo)
                    </button>
                  )}
              </section>

              {/* Top KPI Row */}
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="rounded-2xl border border-l-4 border-emerald-500/80 bg-slate-900 bg-gradient-to-br from-emerald-600/15 to-emerald-500/5 p-4">
                  <div className="text-xs text-slate-300">
                    Projected Income / mo
                  </div>
                  <div className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5">
                    {formatMoney(result.projectedMonthlyIncome)}
                  </div>
                  <div className="text-xs mt-1 tabular-nums text-slate-300">
                    {result.incomeDeltaMonthly === 0 ? (
                      <span>
                        Baseline ({formatMoneyCompact(baselineIncome * 12)}/yr)
                      </span>
                    ) : (
                      <span
                        className={
                          result.incomeDeltaMonthly >= 0
                            ? "text-emerald-300"
                            : "text-amber-300"
                        }
                      >
                        {result.incomeDeltaMonthly >= 0 ? "+" : ""}
                        {formatMoney(result.incomeDeltaMonthly)} (
                        {result.incomeDeltaPct >= 0 ? "+" : ""}
                        {result.incomeDeltaPct}%)
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-l-4 border-rose-500/80 bg-slate-900 bg-gradient-to-br from-rose-600/15 to-rose-500/5 p-4">
                  <div className="text-xs text-slate-300">
                    Living Expenses / mo
                  </div>
                  <div className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5">
                    {formatMoney(result.projectedLivingSpendMonthly)}
                  </div>
                  <div className="text-xs mt-1 text-slate-300 tabular-nums">
                    Fixed {formatMoneyCompact(result.projectedFixedMonthly)} ·
                    Var {formatMoneyCompact(result.projectedVariableMonthly)}
                  </div>
                </div>

                <div
                  className={`rounded-2xl border border-l-4 bg-slate-900 bg-gradient-to-br p-4 ${
                    result.monthlySurplus >= 0
                      ? "border-cyan-500/80 from-cyan-600/15 to-cyan-500/5"
                      : "border-rose-500/80 from-rose-600/20 to-rose-500/5"
                  }`}
                >
                  <div className="text-xs text-slate-300">
                    Monthly Surplus (Save/Invest)
                  </div>
                  <div
                    className={`text-xl sm:text-2xl font-bold tabular-nums mt-0.5 ${
                      result.monthlySurplus >= 0
                        ? "text-cyan-200"
                        : "text-rose-300"
                    }`}
                  >
                    {result.monthlySurplus >= 0 ? "+" : ""}
                    {formatMoney(result.monthlySurplus)}
                  </div>
                  <div className="text-xs mt-1 text-slate-300 tabular-nums">
                    Margin: <strong>{result.savingsRatePct.toFixed(1)}%</strong>{" "}
                    of income
                  </div>
                </div>

                <div className="rounded-2xl border border-l-4 border-purple-500/80 bg-slate-900 bg-gradient-to-br from-purple-600/15 to-purple-500/5 p-4">
                  <div className="text-xs text-slate-300">
                    12-Month Net Surplus
                  </div>
                  <div
                    className={`text-xl sm:text-2xl font-bold tabular-nums mt-0.5 ${
                      result.annualSurplus >= 0 ? "text-white" : "text-rose-300"
                    }`}
                  >
                    {result.annualSurplus >= 0 ? "+" : ""}
                    {formatMoneyCompact(result.annualSurplus)}
                  </div>
                  <div className="text-xs mt-1 text-slate-300 tabular-nums">
                    {monthlySavingsGoal > 0 ? (
                      <span>
                        After {formatMoneyCompact(monthlySavingsGoal)}/mo goal:{" "}
                        <strong
                          className={
                            result.monthlyAfterGoal >= 0
                              ? "text-emerald-300"
                              : "text-amber-300"
                          }
                        >
                          {result.monthlyAfterGoal >= 0 ? "+" : ""}
                          {formatMoneyCompact(result.monthlyAfterGoal)}/mo
                        </strong>
                      </span>
                    ) : (
                      <span>
                        Baseline pace:{" "}
                        {formatMoneyCompact(baselineSurplus * 12)}
                        /yr
                      </span>
                    )}
                  </div>
                </div>
              </section>

              {/* Quick "Drop 1 Income Source" Comparison Strip */}
              {dropOnePreviews.length >= 2 && (
                <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-white">
                        Quick Compare: Dropping 1 Income Source
                      </h2>
                      <p className="text-xs text-slate-400">
                        Click any card to simulate dropping that income source
                        while keeping your current expense sliders
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {dropOnePreviews.map(({ src, res }) => {
                      const name = displayLabel(src.id, src.label);
                      const isActive =
                        enabledSources[src.id] === false &&
                        baseline.incomeSources
                          .filter((x) => x.id !== src.id)
                          .every((x) => enabledSources[x.id] !== false);
                      const badgeCls =
                        res.verdict === "comfortable"
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : res.verdict === "tight"
                            ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                            : "border-rose-500/50 bg-rose-500/15 text-rose-300";

                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => simulateDropOne(src.id, name)}
                          className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer ${
                            isActive
                              ? "border-cyan-400 bg-cyan-950/30 ring-1 ring-cyan-400/40"
                              : "border-slate-700 bg-slate-950/60 hover:border-slate-500"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs text-slate-400">
                                Drop source
                              </div>
                              <div className="font-semibold text-sm text-white truncate">
                                {name}
                              </div>
                              <div className="text-[11px] text-rose-300/90 tabular-nums">
                                -{formatMoney(src.monthlyAvg)}/mo
                              </div>
                            </div>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold shrink-0 ${badgeCls}`}
                            >
                              {res.verdict === "comfortable"
                                ? "Comfortable"
                                : res.verdict === "tight"
                                  ? "Tight"
                                  : "Shortfall"}
                            </span>
                          </div>

                          <div className="mt-2.5 pt-2 border-t border-slate-800 flex items-center justify-between text-xs tabular-nums">
                            <span className="text-slate-400">New Surplus:</span>
                            <span
                              className={`font-semibold ${
                                res.monthlySurplus >= 0
                                  ? "text-emerald-300"
                                  : "text-rose-300"
                              }`}
                            >
                              {res.monthlySurplus >= 0 ? "+" : ""}
                              {formatMoney(res.monthlySurplus)}/mo (
                              {res.savingsRatePct.toFixed(0)}%)
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Interactive Controls: Income Sources (left) & Spending Levers (right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* LEFT: Income Sources */}
                <section className="lg:col-span-6 rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-white">
                        Income Sources
                      </h2>
                      <p className="text-xs text-slate-400">
                        Detected from {activeYear} recurring deposits · Click
                        pencil to rename (e.g. Job 1, Job 2, Job 3)
                      </p>
                    </div>
                  </div>

                  {baseline.incomeSources.length === 0 ? (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                      No recurring deposits detected yet. Add custom income
                      sources below to build your forecast.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {baseline.incomeSources.map((src) => {
                        const enabled = enabledSources[src.id] ?? true;
                        const scale = sourceScalePct[src.id] ?? 100;
                        const effectiveMonthly = enabled
                          ? (src.monthlyAvg * scale) / 100
                          : 0;
                        const shownName = displayLabel(src.id, src.label);

                        return (
                          <div
                            key={src.id}
                            className={`rounded-xl border p-3 transition-colors ${
                              enabled
                                ? "border-slate-700 bg-slate-950/70"
                                : "border-slate-800 bg-slate-950/30 opacity-65"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={enabled}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setEnabledSources((prev) => ({
                                      ...prev,
                                      [src.id]: checked,
                                    }));
                                    setActiveScenarioName("Custom Scenario");
                                  }}
                                  aria-label={`Toggle ${shownName}`}
                                  className="mt-1 h-4 w-4 rounded accent-cyan-500 cursor-pointer"
                                />
                                <div className="min-w-0 flex-1">
                                  {editingLabelId === src.id ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        commitSourceLabel(src.id);
                                      }}
                                      className="flex items-center gap-1.5"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        value={labelDraft}
                                        onChange={(e) =>
                                          setLabelDraft(e.target.value)
                                        }
                                        onBlur={() => commitSourceLabel(src.id)}
                                        className="w-full max-w-[200px] rounded-lg border border-cyan-500 bg-slate-900 px-2 py-0.5 text-xs text-white focus:outline-none"
                                      />
                                    </form>
                                  ) : (
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-sm text-white truncate">
                                        {shownName}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingLabelId(src.id);
                                          setLabelDraft(shownName);
                                        }}
                                        title="Rename income source"
                                        className="text-slate-500 hover:text-cyan-300 cursor-pointer"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                                        {src.frequency}
                                      </span>
                                    </div>
                                  )}
                                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                                    {src.depositCount} deposits across{" "}
                                    {src.monthsActive} mo · avg{" "}
                                    {formatMoney(src.avgDeposit)}/dep
                                  </div>
                                </div>
                              </div>

                              <div className="text-right shrink-0 tabular-nums">
                                <div
                                  className={`text-sm font-semibold ${
                                    enabled
                                      ? "text-emerald-300"
                                      : "text-slate-500 line-through"
                                  }`}
                                >
                                  {formatMoney(effectiveMonthly)}/mo
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {formatMoneyCompact(effectiveMonthly * 12)}/yr
                                </div>
                              </div>
                            </div>

                            {/* Scale quick-buttons when enabled */}
                            {enabled && (
                              <div className="mt-2 flex items-center justify-between gap-2 pl-6">
                                <span className="text-[11px] text-slate-400">
                                  Allocation:
                                </span>
                                <div className="inline-flex gap-1 text-[11px]">
                                  {[100, 75, 50].map((pct) => (
                                    <button
                                      key={pct}
                                      type="button"
                                      onClick={() => {
                                        setSourceScalePct((prev) => ({
                                          ...prev,
                                          [src.id]: pct,
                                        }));
                                        setActiveScenarioName(
                                          "Custom Scenario"
                                        );
                                      }}
                                      className={`px-2 py-0.5 rounded-lg border cursor-pointer ${
                                        scale === pct
                                          ? "border-cyan-500 bg-cyan-500/20 text-cyan-200 font-medium"
                                          : "border-slate-700 text-slate-400 hover:text-white"
                                      }`}
                                    >
                                      {pct}%
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Other / One-off deposits toggle */}
                  {baseline.otherDepositsMonthlyAvg > 0 && (
                    <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs text-slate-300 cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={includeOtherDeposits}
                          onChange={(e) =>
                            setIncludeOtherDeposits(e.target.checked)
                          }
                          className="rounded accent-cyan-500"
                        />
                        <span>Include irregular / one-off deposits</span>
                      </span>
                      <span className="tabular-nums text-slate-400">
                        +{formatMoney(baseline.otherDepositsMonthlyAvg)}/mo
                      </span>
                    </label>
                  )}

                  {/* Custom Hypothetical Incomes */}
                  <div className="pt-2 border-t border-slate-800 space-y-2.5">
                    <div className="text-xs font-semibold text-cyan-300">
                      Add Hypothetical Income (New Job / Consulting / Raise)
                    </div>

                    {customIncomes.length > 0 && (
                      <div className="space-y-1.5">
                        {customIncomes.map((ci) => (
                          <div
                            key={ci.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-cyan-950/20 px-3 py-2 text-xs"
                          >
                            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ci.enabled}
                                onChange={(e) =>
                                  setCustomIncomes((prev) =>
                                    prev.map((x) =>
                                      x.id === ci.id
                                        ? { ...x, enabled: e.target.checked }
                                        : x
                                    )
                                  )
                                }
                                className="rounded accent-cyan-500"
                              />
                              <span className="font-medium text-white truncate">
                                {ci.label}
                              </span>
                              <span className="text-slate-400">
                                ({formatMoney(ci.amount)} {ci.cadence})
                              </span>
                            </label>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="tabular-nums font-semibold text-emerald-300">
                                +{formatMoney(customIncomeMonthly(ci))}/mo
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setCustomIncomes((prev) =>
                                    prev.filter((x) => x.id !== ci.id)
                                  )
                                }
                                aria-label={`Remove ${ci.label}`}
                                className="text-slate-400 hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      onSubmit={addCustomIncome}
                      className="grid grid-cols-12 gap-2"
                    >
                      <input
                        type="text"
                        value={newIncLabel}
                        onChange={(e) => setNewIncLabel(e.target.value)}
                        placeholder="Label (e.g. Consulting)"
                        className="col-span-5 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={newIncAmount}
                        onChange={(e) => setNewIncAmount(e.target.value)}
                        placeholder="$ Amount"
                        className="col-span-3 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                      <select
                        value={newIncCadence}
                        onChange={(e) =>
                          setNewIncCadence(
                            e.target.value as CustomIncomeSource["cadence"]
                          )
                        }
                        className="col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                      >
                        <option value="monthly">/mo</option>
                        <option value="biweekly">/2wk</option>
                        <option value="semimonthly">2×/mo</option>
                        <option value="annual">/yr</option>
                      </select>
                      <button
                        type="submit"
                        className="col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-cyan-500 px-2 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </form>
                  </div>
                </section>

                {/* RIGHT: Spending & Savings Levers */}
                <section className="lg:col-span-6 rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-white">
                        Budget &amp; Spending Levers
                      </h2>
                      <p className="text-xs text-slate-400">
                        Adjust monthly categories &amp; savings target to test
                        what fits comfortably
                      </p>
                    </div>
                  </div>

                  {/* Savings Goal + Starting Reserve */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 block">
                      <span className="text-[11px] text-slate-400 block">
                        Target Savings / Investing ($/mo)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={monthlySavingsGoal || ""}
                        onChange={(e) =>
                          setMonthlySavingsGoal(
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        placeholder={String(
                          Math.round(baseline.baselineTransfersMonthly)
                        )}
                        className="mt-1 w-full bg-transparent text-sm font-semibold text-white focus:outline-none tabular-nums"
                      />
                    </label>
                    <label className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 block">
                      <span className="text-[11px] text-slate-400 block">
                        Starting Cash Reserve ($)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={startingReserve || ""}
                        onChange={(e) =>
                          setStartingReserve(
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        placeholder="0"
                        className="mt-1 w-full bg-transparent text-sm font-semibold text-white focus:outline-none tabular-nums"
                      />
                    </label>
                  </div>

                  {/* Quick Spend Presets */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-400">Quick trims:</span>
                    <button
                      type="button"
                      onClick={() =>
                        trimCategoriesByRx(/dining|fast\s*food|starbucks/i, 70)
                      }
                      className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      Dining/Fast Food -30%
                    </button>
                    <button
                      type="button"
                      onClick={() => trimCategoriesByRx(/.*/, 85)}
                      className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      All Variable -15%
                    </button>
                    <button
                      type="button"
                      onClick={() => setCategoryScalePct({})}
                      className="rounded-xl border border-slate-700 px-2.5 py-1 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    >
                      Reset Spend
                    </button>
                  </div>

                  {/* Variable Spend Sliders */}
                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      Variable / Lifestyle (
                      {formatMoney(result.projectedVariableMonthly)}/mo)
                    </div>
                    {variableCats.map((c) => {
                      const pct = categoryScalePct[c.category] ?? 100;
                      const adj = (c.monthlyAvg * pct) / 100;
                      const diff = adj - c.monthlyAvg;
                      return (
                        <div
                          key={c.category}
                          className="rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-2 font-medium text-slate-100 truncate">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: colorForCategory(c.category),
                                }}
                              />
                              <span className="truncate">{c.category}</span>
                            </span>
                            <span className="tabular-nums shrink-0">
                              <strong className="text-white">
                                {formatMoney(adj)}
                              </strong>
                              <span className="text-slate-500">/mo</span>
                              {diff !== 0 && (
                                <span
                                  className={`ml-1.5 text-[11px] ${
                                    diff < 0
                                      ? "text-emerald-300"
                                      : "text-rose-300"
                                  }`}
                                >
                                  ({diff > 0 ? "+" : ""}
                                  {formatMoneyCompact(diff)})
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <input
                              type="range"
                              min={0}
                              max={150}
                              step={5}
                              value={pct}
                              onChange={(e) => {
                                const nextVal = Number(e.target.value);
                                setCategoryScalePct((prev) => ({
                                  ...prev,
                                  [c.category]: nextVal,
                                }));
                                setActiveScenarioName("Custom Scenario");
                              }}
                              className="flex-1 accent-cyan-500 cursor-pointer"
                            />
                            <span className="w-10 text-right text-[11px] text-slate-400 tabular-nums">
                              {pct}%
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {/* Collapsible Fixed Bills & Debt */}
                    <button
                      type="button"
                      onClick={() => setShowFixedBills((v) => !v)}
                      className="w-full flex items-center justify-between pt-2 text-[11px] uppercase tracking-wider text-slate-400 hover:text-slate-200 font-semibold cursor-pointer"
                    >
                      <span>
                        Fixed Bills &amp; Debt (
                        {formatMoney(result.projectedFixedMonthly)}/mo)
                      </span>
                      {showFixedBills ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {showFixedBills &&
                      fixedCats.map((c) => {
                        const pct = categoryScalePct[c.category] ?? 100;
                        const adj = (c.monthlyAvg * pct) / 100;
                        return (
                          <div
                            key={c.category}
                            className="rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="flex items-center gap-2 font-medium text-slate-100 truncate">
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: colorForCategory(
                                      c.category
                                    ),
                                  }}
                                />
                                <span className="truncate">{c.category}</span>
                              </span>
                              <span className="tabular-nums font-semibold text-white">
                                {formatMoney(adj)}/mo
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <input
                                type="range"
                                min={0}
                                max={150}
                                step={5}
                                value={pct}
                                onChange={(e) => {
                                  const nextVal = Number(e.target.value);
                                  setCategoryScalePct((prev) => ({
                                    ...prev,
                                    [c.category]: nextVal,
                                  }));
                                  setActiveScenarioName("Custom Scenario");
                                }}
                                className="flex-1 accent-cyan-500 cursor-pointer"
                              />
                              <span className="w-10 text-right text-[11px] text-slate-400 tabular-nums">
                                {pct}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </section>
              </div>

              {/* Bottom Charts: Before vs After + 12-Month Trajectory */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5">
                  <div className="mb-3">
                    <h3 className="text-base font-semibold text-white">
                      Monthly Before vs. After
                    </h3>
                    <p className="text-xs text-slate-400">
                      Baseline {activeYear} monthly average vs. simulated
                      scenario
                    </p>
                  </div>
                  <BeforeAfterComparisonChart
                    baselineIncome={baselineIncome}
                    baselineFixed={baseline.baselineFixedMonthly}
                    baselineVariable={baseline.baselineVariableMonthly}
                    baselineSurplus={baselineSurplus}
                    scenarioIncome={result.projectedMonthlyIncome}
                    scenarioFixed={result.projectedFixedMonthly}
                    scenarioVariable={result.projectedVariableMonthly}
                    scenarioSurplus={result.monthlySurplus}
                  />
                </section>

                <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5">
                  <div className="mb-3">
                    <h3 className="text-base font-semibold text-white">
                      12-Month Cumulative Surplus Trajectory
                    </h3>
                    <p className="text-xs text-slate-400">
                      Projected 12-month cash accumulation at current pace vs.
                      simulated scenario
                    </p>
                  </div>
                  <RunwayProjectionChart
                    data={result.projection12Months}
                    isShortfall={result.monthlySurplus < 0}
                  />
                </section>
              </div>
            </>
          ))}
      </div>
    </ProtectedRoute>
  );
}
