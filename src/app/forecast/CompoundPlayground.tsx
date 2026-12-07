"use client";

import React from "react";
import type { DetectedIncomeSource } from "@/lib/forecast/engine";
import {
  runCompoundProjection,
  type CompoundingFrequency,
  type LumpSumDeposit,
  type SavingsGoal,
} from "@/lib/forecast/compound";
import CompoundGrowthChart, {
  colorForGoalIndex,
} from "@/components/charts/CompoundGrowthChart";
import {
  formatMoney,
  formatMoneyCompact,
} from "@/components/charts/chartColors";
import {
  Calendar,
  Check,
  CheckCircle2,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
  X,
  Zap,
} from "lucide-react";

const LS_KEY = "forevian.compound.playground.v1";

type PersistedPlayground = {
  startingBalance: number;
  manualMonthly: number;
  linkedSourceIds: string[];
  annualRatePct: number;
  compounding: CompoundingFrequency;
  horizonYears: number;
  annualContributionStepPct: number;
  lumpSums: LumpSumDeposit[];
  goals: SavingsGoal[];
};

const DEFAULT_GOALS: SavingsGoal[] = [
  { id: "g-150k", label: "Property Down Payment", targetAmount: 150000 },
  {
    id: "g-200k",
    label: "Property + Closing & Reserves",
    targetAmount: 200000,
  },
  { id: "g-350k", label: "Portfolio / Cash Target", targetAmount: 350000 },
];

const DEFAULT_STATE: PersistedPlayground = {
  startingBalance: 100000,
  manualMonthly: 2000,
  linkedSourceIds: [],
  annualRatePct: 3.2,
  compounding: "monthly",
  horizonYears: 5,
  annualContributionStepPct: 0,
  lumpSums: [],
  goals: DEFAULT_GOALS,
};

function formatDurationMonths(months: number): string {
  if (months <= 0) return "Already reached";
  const yrs = Math.floor(months / 12);
  const rem = months % 12;
  if (yrs === 0) return `${rem} mo${rem === 1 ? "" : "s"}`;
  if (rem === 0) return `${yrs} yr${yrs === 1 ? "" : "s"}`;
  return `${yrs} yr ${rem} mo`;
}

type Props = {
  incomeSources: DetectedIncomeSource[];
  displaySourceLabel: (id: string, fallback: string) => string;
  whatIfMonthlySurplus?: number;
};

export default function CompoundPlayground({
  incomeSources,
  displaySourceLabel,
  whatIfMonthlySurplus,
}: Props) {
  const [state, setState] = React.useState<PersistedPlayground>(DEFAULT_STATE);
  const [hydrated, setHydrated] = React.useState(false);

  // Add-goal form
  const [goalLabel, setGoalLabel] = React.useState("");
  const [goalAmount, setGoalAmount] = React.useState("");

  // Edit-goal inline state
  const [editingGoalId, setEditingGoalId] = React.useState<string | null>(null);
  const [editGoalLabel, setEditGoalLabel] = React.useState("");
  const [editGoalAmount, setEditGoalAmount] = React.useState("");

  // Add-lump-sum form
  const [lumpLabel, setLumpLabel] = React.useState("");
  const [lumpAmount, setLumpAmount] = React.useState("");
  const [lumpMonth, setLumpMonth] = React.useState("1");

  // Edit-lump-sum inline state
  const [editingLumpId, setEditingLumpId] = React.useState<string | null>(null);
  const [editLumpLabel, setEditLumpLabel] = React.useState("");
  const [editLumpAmount, setEditLumpAmount] = React.useState("");
  const [editLumpMonth, setEditLumpMonth] = React.useState("1");

  // Schedule table view
  const [scheduleView, setScheduleView] = React.useState<
    "hidden" | "yearly" | "monthly"
  >("yearly");

  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedPlayground>;
        setState((prev) => ({
          ...prev,
          ...parsed,
          goals: Array.isArray(parsed.goals) ? parsed.goals : prev.goals,
          lumpSums: Array.isArray(parsed.lumpSums) ? parsed.lumpSums : [],
          linkedSourceIds: Array.isArray(parsed.linkedSourceIds)
            ? parsed.linkedSourceIds
            : [],
        }));
      }
    } catch {}
    setHydrated(true);
  }, []);

  React.useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch {}
  }, [state, hydrated]);

  // Compute monthly funding from linked detected income sources
  const linkedSourcesMonthly = React.useMemo(() => {
    const selected = new Set(state.linkedSourceIds);
    return +incomeSources
      .filter((s) => selected.has(s.id))
      .reduce((sum, s) => sum + s.monthlyAvg, 0)
      .toFixed(2);
  }, [incomeSources, state.linkedSourceIds]);

  const totalMonthlyContribution = +(
    linkedSourcesMonthly + Math.max(0, state.manualMonthly || 0)
  ).toFixed(2);

  const projection = React.useMemo(
    () =>
      runCompoundProjection({
        startingBalance: state.startingBalance,
        monthlyContribution: totalMonthlyContribution,
        annualRatePct: state.annualRatePct,
        compounding: state.compounding,
        horizonYears: state.horizonYears,
        annualContributionStepPct: state.annualContributionStepPct,
        lumpSums: state.lumpSums,
        goals: state.goals,
      }),
    [state, totalMonthlyContribution]
  );

  const endingMonthlyInterest = React.useMemo(() => {
    const pts = projection.monthlyPoints;
    return pts.length > 1 ? pts[pts.length - 1].monthInterest : 0;
  }, [projection.monthlyPoints]);

  function toggleLinkedSource(id: string) {
    setState((prev) => {
      const has = prev.linkedSourceIds.includes(id);
      const nextLinked = has
        ? prev.linkedSourceIds.filter((x) => x !== id)
        : [...prev.linkedSourceIds, id];
      // When linking the very first job source while manualMonthly is still at the default 2000,
      // zero out manualMonthly so the linked job's exact monthly income drives the contribution cleanly.
      const clearDefaultManual =
        !has &&
        prev.linkedSourceIds.length === 0 &&
        prev.manualMonthly === DEFAULT_STATE.manualMonthly;
      return {
        ...prev,
        linkedSourceIds: nextLinked,
        manualMonthly: clearDefaultManual ? 0 : prev.manualMonthly,
      };
    });
  }

  function addLumpSum(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(lumpAmount.replace(/[^0-9.]/g, ""));
    const mo = Math.max(1, Math.round(Number(lumpMonth) || 1));
    if (!Number.isFinite(amt) || amt <= 0) return;
    const item: LumpSumDeposit = {
      id: `lump_${Date.now()}`,
      label: lumpLabel.trim() || `One-time Deposit (Mo ${mo})`,
      amount: amt,
      monthOffset: mo,
      enabled: true,
    };
    setState((prev) => ({ ...prev, lumpSums: [...prev.lumpSums, item] }));
    setLumpLabel("");
    setLumpAmount("");
    setLumpMonth("1");
  }

  function quickAddLump(amount: number, label: string) {
    const item: LumpSumDeposit = {
      id: `lump_${Date.now()}_${amount}`,
      label,
      amount,
      monthOffset: 1,
      enabled: true,
    };
    setState((prev) => ({ ...prev, lumpSums: [...prev.lumpSums, item] }));
  }

  function addGoal(e: React.FormEvent) {
    e.preventDefault();
    const target = Number(goalAmount.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(target) || target <= 0) return;
    const item: SavingsGoal = {
      id: `goal_${Date.now()}`,
      label: goalLabel.trim() || `Goal (${formatMoneyCompact(target)})`,
      targetAmount: target,
    };
    setState((prev) => ({
      ...prev,
      goals: [...prev.goals, item].sort(
        (a, b) => a.targetAmount - b.targetAmount
      ),
    }));
    setGoalLabel("");
    setGoalAmount("");
  }

  function startEditGoal(goal: SavingsGoal) {
    setEditingGoalId(goal.id);
    setEditGoalLabel(goal.label);
    setEditGoalAmount(String(goal.targetAmount));
  }

  function saveEditGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGoalId) return;
    const target = Number(editGoalAmount.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(target) || target <= 0) return;
    const label =
      editGoalLabel.trim() || `Goal (${formatMoneyCompact(target)})`;
    setState((prev) => ({
      ...prev,
      goals: prev.goals
        .map((g) =>
          g.id === editingGoalId ? { ...g, label, targetAmount: target } : g
        )
        .sort((a, b) => a.targetAmount - b.targetAmount),
    }));
    setEditingGoalId(null);
  }

  function startEditLump(ls: LumpSumDeposit) {
    setEditingLumpId(ls.id);
    setEditLumpLabel(ls.label);
    setEditLumpAmount(String(ls.amount));
    setEditLumpMonth(String(ls.monthOffset));
  }

  function saveEditLump(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLumpId) return;
    const amt = Number(editLumpAmount.replace(/[^0-9.]/g, ""));
    const mo = Math.max(1, Math.round(Number(editLumpMonth) || 1));
    if (!Number.isFinite(amt) || amt <= 0) return;
    const label = editLumpLabel.trim() || `One-time Deposit (Mo ${mo})`;
    setState((prev) => ({
      ...prev,
      lumpSums: prev.lumpSums.map((x) =>
        x.id === editingLumpId
          ? { ...x, label, amount: amt, monthOffset: mo }
          : x
      ),
    }));
    setEditingLumpId(null);
  }

  function resetPlayground() {
    setEditingGoalId(null);
    setEditingLumpId(null);
    setState(DEFAULT_STATE);
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-l-4 border-cyan-500/80 bg-slate-900 bg-gradient-to-br from-cyan-600/15 to-cyan-500/5 p-4">
          <div className="text-xs text-slate-300">
            Projected Balance ({state.horizonYears} yr
            {state.horizonYears === 1 ? "" : "s"})
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5">
            {formatMoney(projection.finalBalance)}
          </div>
          <div className="text-xs text-cyan-200/90 mt-1 tabular-nums">
            Effective APY: {projection.effectiveApyPct.toFixed(2)}%
          </div>
        </div>

        <div className="rounded-2xl border border-l-4 border-emerald-500/80 bg-slate-900 bg-gradient-to-br from-emerald-600/15 to-emerald-500/5 p-4">
          <div className="text-xs text-slate-300">Compound Interest Earned</div>
          <div className="text-xl sm:text-2xl font-bold text-emerald-300 tabular-nums mt-0.5">
            +{formatMoney(projection.totalInterestEarned)}
          </div>
          <div className="text-xs text-slate-300 mt-1 tabular-nums">
            {projection.interestSharePct.toFixed(1)}% of ending balance ·{" "}
            {formatMoney(endingMonthlyInterest)}/mo by Yr {state.horizonYears}
          </div>
        </div>

        <div className="rounded-2xl border border-l-4 border-sky-500/80 bg-slate-900 bg-gradient-to-br from-sky-600/15 to-sky-500/5 p-4">
          <div className="text-xs text-slate-300">Monthly Contribution</div>
          <div className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5">
            {formatMoney(totalMonthlyContribution)}/mo
          </div>
          <div className="text-xs text-slate-300 mt-1 tabular-nums">
            {formatMoneyCompact(projection.totalMonthlyContributions)} added
            over {state.horizonYears} yrs
          </div>
        </div>

        <div className="rounded-2xl border border-l-4 border-amber-500/80 bg-slate-900 bg-gradient-to-br from-amber-600/15 to-amber-500/5 p-4">
          <div className="text-xs text-slate-300">
            Starting + Lump Sum Deposits
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5">
            {formatMoneyCompact(
              projection.startingPrincipal + projection.totalLumpSums
            )}
          </div>
          <div className="text-xs text-slate-300 mt-1 tabular-nums">
            Start {formatMoneyCompact(projection.startingPrincipal)}
            {projection.totalLumpSums > 0
              ? ` + ${formatMoneyCompact(projection.totalLumpSums)} lump sums`
              : " · no lump sums"}
          </div>
        </div>
      </section>

      {/* Main Stacked Area Growth Chart */}
      <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Investment Property &amp; Savings Growth Curve
            </h2>
            <p className="text-xs text-slate-400">
              Starting principal, monthly + lump-sum deposits, and compounding
              interest over {state.horizonYears} year
              {state.horizonYears === 1 ? "" : "s"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {[1, 2, 3, 5, 10, 20].map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() =>
                  setState((prev) => ({ ...prev, horizonYears: yr }))
                }
                className={`px-2.5 py-1 rounded-xl border cursor-pointer transition-colors ${
                  state.horizonYears === yr
                    ? "border-cyan-400 bg-cyan-500 text-slate-950 font-semibold"
                    : "border-slate-700 bg-slate-950/60 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {yr}y
              </button>
            ))}
            <button
              type="button"
              onClick={resetPlayground}
              title="Reset playground to defaults"
              className="ml-1 inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
        </div>

        <CompoundGrowthChart
          points={projection.monthlyPoints}
          goalResults={projection.goalResults}
          height={360}
        />
      </section>

      {/* Milestone Goals Tracker */}
      <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Target className="h-4 w-4 text-amber-400" />
              Goal Milestones &amp; Time-to-Target
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Add, edit, or delete milestones — colors match the vertical &amp;
              horizontal goal crosshairs above
            </p>
          </div>
          {state.goals.length === 0 && (
            <button
              type="button"
              onClick={() =>
                setState((prev) => ({ ...prev, goals: DEFAULT_GOALS }))
              }
              className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Restore default goals
            </button>
          )}
        </div>

        {projection.goalResults.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 text-center text-xs text-slate-400">
            No goals yet. Add your first target milestone below!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[...projection.goalResults]
              .sort((a, b) => a.goal.targetAmount - b.goal.targetAmount)
              .map((gr, idx) => {
                const goalColor = colorForGoalIndex(idx);
                const isEditing = editingGoalId === gr.goal.id;
                return (
                  <div
                    key={gr.goal.id}
                    style={{ borderLeftColor: goalColor }}
                    className="rounded-2xl border border-l-4 border-slate-700 bg-slate-950/70 p-4 flex flex-col justify-between gap-3"
                  >
                    {isEditing ? (
                      <form
                        onSubmit={saveEditGoal}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingGoalId(null);
                        }}
                        className="space-y-2.5"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                          Edit Milestone
                        </div>
                        <input
                          type="text"
                          autoFocus
                          value={editGoalLabel}
                          onChange={(e) => setEditGoalLabel(e.target.value)}
                          placeholder="Goal name"
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                        />
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={editGoalAmount}
                          onChange={(e) => setEditGoalAmount(e.target.value)}
                          placeholder="$ Target amount"
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white tabular-nums focus:border-cyan-500 focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingGoalId(null)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-xl bg-cyan-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer"
                          >
                            <Check className="h-3 w-3" />
                            Save
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => startEditGoal(gr.goal)}
                            title="Click to edit goal"
                            className="min-w-0 text-left group cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-white group-hover:text-cyan-200 transition-colors">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: goalColor }}
                              />
                              <span className="truncate">{gr.goal.label}</span>
                            </div>
                            <div
                              className="text-lg font-bold tabular-nums mt-0.5"
                              style={{ color: goalColor }}
                            >
                              {formatMoney(gr.goal.targetAmount)}
                            </div>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditGoal(gr.goal)}
                              aria-label={`Edit goal ${gr.goal.label}`}
                              title="Edit goal"
                              className="text-slate-500 hover:text-cyan-300 cursor-pointer p-1 rounded-lg hover:bg-slate-800/80"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (editingGoalId === gr.goal.id) {
                                  setEditingGoalId(null);
                                }
                                setState((prev) => ({
                                  ...prev,
                                  goals: prev.goals.filter(
                                    (g) => g.id !== gr.goal.id
                                  ),
                                }));
                              }}
                              aria-label={`Delete goal ${gr.goal.label}`}
                              title="Delete goal"
                              className="text-slate-500 hover:text-rose-300 cursor-pointer p-1 rounded-lg hover:bg-slate-800/80"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Progress bar from starting balance */}
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1 tabular-nums">
                            <span>Current progress</span>
                            <span>{gr.progressPct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${gr.progressPct}%`,
                                backgroundColor: goalColor,
                              }}
                            />
                          </div>
                        </div>

                        {/* ETA readout */}
                        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-1 text-xs">
                          {gr.alreadyMet ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                              <CheckCircle2 className="h-4 w-4" />
                              Already funded!
                            </span>
                          ) : gr.reachedMonthIndex !== null ? (
                            <>
                              <span
                                className="inline-flex items-center gap-1.5 font-semibold"
                                style={{ color: goalColor }}
                              >
                                <Calendar className="h-3.5 w-3.5" />
                                {gr.reachedDateLabel}
                              </span>
                              <span className="text-slate-300 tabular-nums">
                                {formatDurationMonths(gr.reachedMonthIndex)}
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-400">
                              &gt; 30 years at current inputs
                            </span>
                          )}
                        </div>

                        {gr.monthsSavedByLumpSums > 0 && (
                          <div className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                            <Zap className="h-3 w-3 shrink-0" />
                            Lump sums get you there {
                              gr.monthsSavedByLumpSums
                            }{" "}
                            month{gr.monthsSavedByLumpSums === 1 ? "" : "s"}{" "}
                            faster!
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
          </div>
        )}

        {/* Add Custom Goal Form */}
        <form
          onSubmit={addGoal}
          className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800"
        >
          <input
            type="text"
            value={goalLabel}
            onChange={(e) => setGoalLabel(e.target.value)}
            placeholder='Add a goal (e.g. "Duplex 25% Down")'
            className="flex-1 min-w-[200px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <input
            type="number"
            min="0"
            step="any"
            value={goalAmount}
            onChange={(e) => setGoalAmount(e.target.value)}
            placeholder="$ Target (e.g. 250000)"
            className="w-44 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Goal
          </button>
        </form>
      </section>

      {/* Two-Column Controls: Account & Contributions (Left) | Lump Sums & Rate (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT: Starting Balance & Monthly Contribution Funding */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">
            Funding &amp; Monthly Contributions
          </h2>

          {/* Starting Balance */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">
                Starting Balance ($)
              </span>
              <input
                type="number"
                min="0"
                step="any"
                value={state.startingBalance}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    startingBalance: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-32 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-right text-sm font-semibold text-white tabular-nums focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <input
              type="range"
              min={0}
              max={500000}
              step={5000}
              value={Math.min(500000, state.startingBalance)}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  startingBalance: Number(e.target.value),
                }))
              }
              className="w-full accent-cyan-500 cursor-pointer"
            />
          </div>

          {/* 1-Click Link Detected 2026 Income Sources (e.g., Constellis / Lexso) */}
          {incomeSources.length > 0 && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/15 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  Sweep Income Directly Into This Bucket
                </div>
                {linkedSourcesMonthly > 0 && (
                  <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                    +{formatMoney(linkedSourcesMonthly)}/mo
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                Check any detected income source (e.g. Constellis / Lexso) to
                route 100% of its monthly average straight into this fund:
              </p>
              <div className="space-y-1.5">
                {incomeSources.map((src) => {
                  const checked = state.linkedSourceIds.includes(src.id);
                  const name = displaySourceLabel(src.id, src.label);
                  return (
                    <label
                      key={src.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? "border-cyan-400 bg-cyan-500/15 text-white"
                          : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLinkedSource(src.id)}
                          className="rounded accent-cyan-500"
                        />
                        <span className="font-medium truncate">{name}</span>
                        <span className="text-[10px] text-slate-400">
                          ({src.frequency})
                        </span>
                      </span>
                      <span className="tabular-nums font-semibold text-emerald-300 shrink-0">
                        +{formatMoney(src.monthlyAvg)}/mo
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Additional / Manual Monthly Contribution */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300 font-medium">
                {linkedSourcesMonthly > 0
                  ? "Additional Monthly Contribution ($)"
                  : "Monthly Contribution ($)"}
              </span>
              <div className="flex items-center gap-2">
                {typeof whatIfMonthlySurplus === "number" &&
                  whatIfMonthlySurplus > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          linkedSourceIds: [],
                          manualMonthly: Math.round(whatIfMonthlySurplus),
                        }))
                      }
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      Use What-If Surplus (
                      {formatMoneyCompact(whatIfMonthlySurplus)})
                    </button>
                  )}
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={state.manualMonthly}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      manualMonthly: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-right text-sm font-semibold text-white tabular-nums focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={20000}
              step={250}
              value={Math.min(20000, state.manualMonthly)}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  manualMonthly: Number(e.target.value),
                }))
              }
              className="w-full accent-cyan-500 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>$0</span>
              <span>
                Combined total:{" "}
                <strong className="text-white tabular-nums">
                  {formatMoney(totalMonthlyContribution)}/mo
                </strong>
              </span>
              <span>$20k/mo</span>
            </div>
          </div>
        </section>

        {/* RIGHT: Interest Rate, Compounding & One-Time Lump Sum Deposits */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">
            Yield &amp; One-Time Lump Sums
          </h2>

          {/* Interest Rate & Compounding */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300 font-medium">
                Annual Interest Rate (%)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="25"
                  step="any"
                  value={state.annualRatePct}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      annualRatePct: Math.max(
                        0,
                        Math.min(25, Number(e.target.value) || 0)
                      ),
                    }))
                  }
                  className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-right text-sm font-semibold text-emerald-300 tabular-nums focus:border-cyan-500 focus:outline-none"
                />
                <select
                  value={state.compounding}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      compounding: e.target.value as CompoundingFrequency,
                    }))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="daily">Daily</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annually</option>
                </select>
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={15}
              step={0.1}
              value={Math.min(15, state.annualRatePct)}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  annualRatePct: Number(e.target.value),
                }))
              }
              className="w-full accent-emerald-500 cursor-pointer"
            />

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-400">Presets:</span>
              {[
                { label: "3.2% HYSA", val: 3.2 },
                { label: "4.25% T-Bills", val: 4.25 },
                { label: "7% Index", val: 7.0 },
                { label: "10% S&P Avg", val: 10.0 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setState((prev) => ({ ...prev, annualRatePct: p.val }))
                  }
                  className={`rounded-lg border px-2 py-0.5 cursor-pointer ${
                    Math.abs(state.annualRatePct - p.val) < 0.01
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-200 font-medium"
                      : "border-slate-700 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* One-Time Lump Sum Deposits */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-white">
                One-Time Lump Sum Deposits
              </div>
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => quickAddLump(10000, "+$10k Windfall")}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  +$10k Now
                </button>
                <button
                  type="button"
                  onClick={() => quickAddLump(25000, "+$25k Windfall")}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  +$25k Now
                </button>
                <button
                  type="button"
                  onClick={() => quickAddLump(50000, "+$50k Windfall")}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  +$50k Now
                </button>
              </div>
            </div>

            {state.lumpSums.length > 0 && (
              <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                {state.lumpSums.map((ls) =>
                  editingLumpId === ls.id ? (
                    <form
                      key={ls.id}
                      onSubmit={saveEditLump}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditingLumpId(null);
                      }}
                      className="grid grid-cols-12 gap-1.5 rounded-xl border border-cyan-500/50 bg-slate-900/90 p-2 text-xs"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={editLumpLabel}
                        onChange={(e) => setEditLumpLabel(e.target.value)}
                        className="col-span-5 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white focus:border-cyan-500 focus:outline-none"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={editLumpAmount}
                        onChange={(e) => setEditLumpAmount(e.target.value)}
                        className="col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white tabular-nums focus:border-cyan-500 focus:outline-none"
                      />
                      <input
                        type="number"
                        min="1"
                        max={state.horizonYears * 12}
                        value={editLumpMonth}
                        onChange={(e) => setEditLumpMonth(e.target.value)}
                        title="Month #"
                        className="col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-white text-center focus:border-cyan-500 focus:outline-none"
                      />
                      <div className="col-span-2 flex items-center justify-end gap-1">
                        <button
                          type="submit"
                          aria-label="Save deposit"
                          className="rounded-lg bg-cyan-500 p-1 text-slate-950 hover:bg-cyan-400 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLumpId(null)}
                          aria-label="Cancel edit"
                          className="rounded-lg border border-slate-700 p-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div
                      key={ls.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                        ls.enabled
                          ? "border-amber-500/40 bg-amber-950/20"
                          : "border-slate-800 bg-slate-900/40 opacity-55"
                      }`}
                    >
                      <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ls.enabled}
                          onChange={(e) =>
                            setState((prev) => ({
                              ...prev,
                              lumpSums: prev.lumpSums.map((x) =>
                                x.id === ls.id
                                  ? { ...x, enabled: e.target.checked }
                                  : x
                              ),
                            }))
                          }
                          className="rounded accent-amber-500"
                        />
                        <span className="font-medium text-white truncate">
                          {ls.label}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          (Mo {ls.monthOffset})
                        </span>
                      </label>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="tabular-nums font-semibold text-amber-300">
                          +{formatMoney(ls.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => startEditLump(ls)}
                          aria-label={`Edit ${ls.label}`}
                          title="Edit deposit"
                          className="text-slate-400 hover:text-cyan-300 cursor-pointer p-0.5"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setState((prev) => ({
                              ...prev,
                              lumpSums: prev.lumpSums.filter(
                                (x) => x.id !== ls.id
                              ),
                            }))
                          }
                          aria-label={`Remove ${ls.label}`}
                          title="Delete deposit"
                          className="text-slate-400 hover:text-rose-300 cursor-pointer p-0.5"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            <form onSubmit={addLumpSum} className="grid grid-cols-12 gap-2">
              <input
                type="text"
                value={lumpLabel}
                onChange={(e) => setLumpLabel(e.target.value)}
                placeholder="Label (e.g. Bonus / Tax Refund)"
                className="col-span-5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <input
                type="number"
                min="0"
                step="any"
                value={lumpAmount}
                onChange={(e) => setLumpAmount(e.target.value)}
                placeholder="$ Amount"
                className="col-span-3 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <input
                type="number"
                min="1"
                max={state.horizonYears * 12}
                value={lumpMonth}
                onChange={(e) => setLumpMonth(e.target.value)}
                title="Month number from today (1 = next month)"
                placeholder="Mo #"
                className="col-span-2 rounded-xl border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white text-center focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                className="col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-amber-500 px-2 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* Collapsible Year-by-Year / Month-by-Month Breakdown Table */}
      <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-white">
              Compounding Schedule
            </h3>
            <p className="text-xs text-slate-400">
              Exact balance, contributions, lump sums, and interest breakdown
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5 text-xs">
            {(["yearly", "monthly", "hidden"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setScheduleView(v)}
                className={`px-2.5 py-1 rounded-lg capitalize cursor-pointer ${
                  scheduleView === v
                    ? "bg-cyan-500 text-slate-950 font-semibold"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                {v === "hidden" ? "Hide" : v}
              </button>
            ))}
          </div>
        </div>

        {scheduleView === "yearly" && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-800/60 text-slate-300">
                <tr>
                  <th className="text-left p-2.5">Year</th>
                  <th className="text-right p-2.5">Start Balance</th>
                  <th className="text-right p-2.5">Monthly Added</th>
                  <th className="text-right p-2.5">Lump Sums</th>
                  <th className="text-right p-2.5">Interest Earned</th>
                  <th className="text-right p-2.5">End Balance</th>
                </tr>
              </thead>
              <tbody>
                {projection.yearlyRows.map((row) => (
                  <tr
                    key={row.yearNumber}
                    className="border-t border-slate-800 tabular-nums"
                  >
                    <td className="p-2.5 font-medium text-white">
                      Year {row.yearNumber}{" "}
                      <span className="text-xs text-slate-400">
                        ({row.dateLabel})
                      </span>
                    </td>
                    <td className="p-2.5 text-right text-slate-300">
                      {formatMoney(row.startBalance)}
                    </td>
                    <td className="p-2.5 text-right text-cyan-200">
                      +{formatMoney(row.yearContributions)}
                    </td>
                    <td className="p-2.5 text-right text-amber-300">
                      {row.yearLumpSums > 0
                        ? `+${formatMoney(row.yearLumpSums)}`
                        : "—"}
                    </td>
                    <td className="p-2.5 text-right text-emerald-300 font-medium">
                      +{formatMoney(row.yearInterest)}
                    </td>
                    <td className="p-2.5 text-right text-white font-semibold">
                      {formatMoney(row.endBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {scheduleView === "monthly" && (
          <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-900 text-slate-300 border-b border-slate-800">
                <tr>
                  <th className="text-left p-2">Month</th>
                  <th className="text-right p-2">Contribution</th>
                  <th className="text-right p-2">Lump Sum</th>
                  <th className="text-right p-2">Interest</th>
                  <th className="text-right p-2">Total Interest</th>
                  <th className="text-right p-2">Ending Balance</th>
                </tr>
              </thead>
              <tbody>
                {projection.monthlyPoints.slice(1).map((pt) => (
                  <tr
                    key={pt.monthIndex}
                    className="border-t border-slate-800/80 tabular-nums"
                  >
                    <td className="p-2 text-slate-200">
                      Mo {pt.monthIndex}{" "}
                      <span className="text-slate-400">({pt.dateLabel})</span>
                    </td>
                    <td className="p-2 text-right text-cyan-200">
                      +{formatMoney(pt.monthContribution)}
                    </td>
                    <td className="p-2 text-right text-amber-300">
                      {pt.monthLumpSum > 0
                        ? `+${formatMoney(pt.monthLumpSum)}`
                        : "—"}
                    </td>
                    <td className="p-2 text-right text-emerald-300">
                      +{formatMoney(pt.monthInterest)}
                    </td>
                    <td className="p-2 text-right text-emerald-200/80">
                      {formatMoney(pt.cumulativeInterest)}
                    </td>
                    <td className="p-2 text-right text-white font-semibold">
                      {formatMoney(pt.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
