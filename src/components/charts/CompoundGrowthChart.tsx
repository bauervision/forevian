"use client";

import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from "recharts";
import type {
  CompoundMonthPoint,
  GoalMilestoneResult,
} from "@/lib/forecast/compound";
import { formatMoney, formatMoneyCompact } from "./chartColors";

/**
 * Zone colors:
 *   Index 0 = before first goal (Cyan)
 *   Index 1 = after Goal 1 is met (Emerald)
 *   Index 2 = after Goal 2 is met (Amber)
 *   Index 3 = after Goal 3 is met (Purple)
 *   Index 4 = after Goal 4 is met (Pink)
 *   Index 5 = after Goal 5 is met (Sky)
 */
export const MILESTONE_ZONE_COLORS = [
  "#06b6d4", // cyan-500 (building toward Goal 1)
  "#10b981", // emerald-500 (Goal 1 achieved)
  "#f59e0b", // amber-500 (Goal 2 achieved)
  "#a855f7", // purple-500 (Goal 3 achieved)
  "#ec4899", // pink-500 (Goal 4 achieved)
  "#38bdf8", // sky-400 (Goal 5 achieved)
] as const;

export function colorForGoalIndex(idx: number): string {
  return MILESTONE_ZONE_COLORS[(idx + 1) % MILESTONE_ZONE_COLORS.length];
}

type Props = {
  points: CompoundMonthPoint[];
  goalResults: GoalMilestoneResult[];
  height?: number;
};

type ChartStyle = "milestones" | "stacked";

export default function CompoundGrowthChart({
  points,
  goalResults,
  height = 360,
}: Props) {
  const [chartStyle, setChartStyle] = React.useState<ChartStyle>("milestones");
  const uid = React.useId().replace(/:/g, "");

  const maxMonth = points.length ? points[points.length - 1].monthIndex : 12;

  const dateByMonth = React.useMemo(() => {
    const map = new Map<number, string>();
    for (const p of points) map.set(p.monthIndex, p.dateLabel);
    return map;
  }, [points]);

  // Sort goals by target amount ascending and assign stable milestone colors
  const orderedGoals = React.useMemo(() => {
    return [...goalResults]
      .filter((gr) => gr.goal.targetAmount > 0)
      .sort((a, b) => a.goal.targetAmount - b.goal.targetAmount)
      .map((gr, idx) => ({
        ...gr,
        color: colorForGoalIndex(idx),
        inHorizon:
          gr.reachedMonthIndex !== null &&
          gr.reachedMonthIndex > 0 &&
          gr.reachedMonthIndex <= maxMonth,
      }));
  }, [goalResults, maxMonth]);

  // Ensure every reached goal month & lump-sum month stays in the plotted dataset
  const sampled = React.useMemo(() => {
    const chartPoints = points.map((p) => ({
      ...p,
      principalPlusContributions: +(
        p.startingPrincipal + p.cumulativeContributions
      ).toFixed(2),
    }));

    if (chartPoints.length <= 61) return chartPoints;
    const goalMonths = new Set(
      orderedGoals
        .filter((g) => g.inHorizon && g.reachedMonthIndex !== null)
        .map((g) => g.reachedMonthIndex as number)
    );
    const step = chartPoints.length > 180 ? 6 : 3;
    return chartPoints.filter(
      (p, idx) =>
        idx === 0 ||
        idx === chartPoints.length - 1 ||
        p.monthIndex % step === 0 ||
        p.monthLumpSum > 0 ||
        goalMonths.has(p.monthIndex)
    );
  }, [points, orderedGoals]);

  const maxBalance = React.useMemo(
    () => Math.max(1, ...points.map((p) => p.balance)),
    [points]
  );

  // Horizontal goal lines visible within (or slightly above) plotted balance
  const visibleGoals = React.useMemo(
    () => orderedGoals.filter((g) => g.goal.targetAmount <= maxBalance * 1.15),
    [orderedGoals, maxBalance]
  );

  // Reached goals inside current chart window (for vertical crosshairs + color shifts)
  const reachedInHorizon = React.useMemo(
    () =>
      orderedGoals
        .filter((g) => g.inHorizon && g.reachedMonthIndex !== null)
        .sort(
          (a, b) => (a.reachedMonthIndex ?? 0) - (b.reachedMonthIndex ?? 0)
        ),
    [orderedGoals]
  );

  const yDomainMax = React.useMemo(() => {
    const goalMax = visibleGoals.reduce(
      (m, g) => Math.max(m, g.goal.targetAmount),
      0
    );
    return Math.ceil(Math.max(maxBalance, goalMax) * 1.08);
  }, [maxBalance, visibleGoals]);

  // Build exact hard-stop horizontal SVG linear gradient stops matching each goal's reachedMonthIndex
  const gradientStops = React.useMemo(() => {
    // Determine initial color (if some goals are already met at month 0, start at that phase color)
    const alreadyMetCount = orderedGoals.filter((g) => g.alreadyMet).length;
    let currentColor: string =
      MILESTONE_ZONE_COLORS[alreadyMetCount % MILESTONE_ZONE_COLORS.length];

    const stops: Array<{ offset: string; color: string }> = [
      { offset: "0%", color: currentColor },
    ];

    for (const g of reachedInHorizon) {
      const m = g.reachedMonthIndex ?? 0;
      const pct = Math.max(0, Math.min(100, (m / Math.max(1, maxMonth)) * 100));
      const pctStr = `${pct.toFixed(3)}%`;
      stops.push({ offset: pctStr, color: currentColor });
      currentColor = g.color;
      stops.push({ offset: pctStr, color: currentColor });
    }

    stops.push({ offset: "100%", color: currentColor });
    return stops;
  }, [orderedGoals, reachedInHorizon, maxMonth]);

  // Generate clean evenly spaced numeric X ticks
  const xTicks = React.useMemo(() => {
    const targetTicks = maxMonth <= 12 ? 6 : maxMonth <= 36 ? 7 : 6;
    const step = Math.max(1, Math.round(maxMonth / targetTicks));
    const ticks: number[] = [0];
    for (let m = step; m < maxMonth; m += step) {
      ticks.push(m);
    }
    if (ticks[ticks.length - 1] !== maxMonth) ticks.push(maxMonth);
    return ticks;
  }, [maxMonth]);

  const strokeGradId = `compound-stroke-${uid}`;
  const fillGradId = `compound-fill-${uid}`;

  return (
    <div className="space-y-3">
      {/* Top Milestone Chips + Chart Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950/70 px-2.5 py-0.5 text-slate-300">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: MILESTONE_ZONE_COLORS[0] }}
            />
            Building
          </span>
          {orderedGoals.map((g) => (
            <span
              key={g.goal.id}
              className="inline-flex items-center gap-1.5 rounded-full border bg-slate-950/70 px-2.5 py-0.5 text-slate-200"
              style={{ borderColor: `${g.color}66` }}
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: g.color }}
              />
              <span className="font-medium truncate max-w-[140px]">
                {g.goal.label}
              </span>
              <span className="text-slate-400 tabular-nums">
                {g.alreadyMet
                  ? "Met"
                  : g.reachedDateLabel
                    ? `· ${g.reachedDateLabel}`
                    : "· >30y"}
              </span>
            </span>
          ))}
        </div>

        <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setChartStyle("milestones")}
            className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
              chartStyle === "milestones"
                ? "bg-cyan-500 text-slate-950 font-semibold"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Milestone Zones
          </button>
          <button
            type="button"
            onClick={() => setChartStyle("stacked")}
            className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
              chartStyle === "stacked"
                ? "bg-cyan-500 text-slate-950 font-semibold"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Principal vs. Interest
          </button>
        </div>
      </div>

      {/* Main Chart */}
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={sampled}
            margin={{ top: 26, right: 20, left: 4, bottom: 8 }}
          >
            <defs>
              <linearGradient
                id={strokeGradId}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                {gradientStops.map((s, idx) => (
                  <stop
                    key={`s-${idx}`}
                    offset={s.offset}
                    stopColor={s.color}
                    stopOpacity={1}
                  />
                ))}
              </linearGradient>
              <linearGradient id={fillGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                {gradientStops.map((s, idx) => (
                  <stop
                    key={`f-${idx}`}
                    offset={s.offset}
                    stopColor={s.color}
                    stopOpacity={0.32}
                  />
                ))}
              </linearGradient>
            </defs>

            <CartesianGrid
              strokeDasharray="3 3"
              stroke="#1e293b"
              vertical={false}
            />
            <XAxis
              dataKey="monthIndex"
              type="number"
              domain={[0, maxMonth]}
              ticks={xTicks}
              stroke="#94a3b8"
              tick={{ fill: "#94a3b8", fontSize: 11 }}
              tickLine={false}
              tickFormatter={(m) => dateByMonth.get(Number(m)) ?? `Mo ${m}`}
            />
            <YAxis
              domain={[0, yDomainMax]}
              stroke="#94a3b8"
              tick={{ fill: "#94a3b8", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => formatMoneyCompact(Number(v))}
              width={66}
            />

            {/* Horizontal dashed goal lines */}
            {visibleGoals.map((g) => (
              <ReferenceLine
                key={`hy-${g.goal.id}`}
                y={g.goal.targetAmount}
                stroke={g.color}
                strokeDasharray="5 4"
                strokeOpacity={0.7}
                label={{
                  value: `${g.goal.label} (${formatMoneyCompact(g.goal.targetAmount)})`,
                  position: "insideTopRight",
                  fill: g.color,
                  fontSize: 11,
                }}
              />
            ))}

            {/* Vertical dashed goal-met lines aligned with each horizontal goal line */}
            {reachedInHorizon.map((g, idx) => (
              <ReferenceLine
                key={`vx-${g.goal.id}`}
                x={g.reachedMonthIndex as number}
                stroke={g.color}
                strokeDasharray="4 4"
                strokeWidth={1.5}
                strokeOpacity={0.9}
                label={{
                  value: `${g.reachedDateLabel} (Mo ${g.reachedMonthIndex})`,
                  position: "top",
                  dy: idx % 2 === 1 ? -11 : 0,
                  fill: g.color,
                  fontSize: 10,
                  fontWeight: 600,
                }}
              />
            ))}

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0]?.payload as
                  CompoundMonthPoint | undefined;
                if (!pt) return null;
                const metAtThisPoint = orderedGoals.filter(
                  (g) => pt.balance >= g.goal.targetAmount
                );
                return (
                  <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl space-y-1 min-w-[230px]">
                    <div className="flex items-center justify-between font-semibold text-white mb-1">
                      <span>{pt.dateLabel}</span>
                      <span className="text-slate-400">
                        Month {pt.monthIndex}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-400">Starting Balance</span>
                      <span className="tabular-nums text-slate-200">
                        {formatMoney(pt.startingPrincipal)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-cyan-300">Added Contributions</span>
                      <span className="tabular-nums text-white">
                        {formatMoney(pt.cumulativeContributions)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-emerald-300">
                        Compound Interest
                      </span>
                      <span className="tabular-nums text-emerald-200 font-medium">
                        +{formatMoney(pt.cumulativeInterest)}
                      </span>
                    </div>
                    {pt.monthLumpSum > 0 && (
                      <div className="flex justify-between gap-4 text-amber-300">
                        <span>One-time Deposit</span>
                        <span className="tabular-nums font-medium">
                          +{formatMoney(pt.monthLumpSum)}
                        </span>
                      </div>
                    )}
                    <div className="pt-1 mt-1 border-t border-slate-800 flex justify-between gap-4 font-semibold">
                      <span className="text-white">Total Balance</span>
                      <span className="tabular-nums text-cyan-200">
                        {formatMoney(pt.balance)}
                      </span>
                    </div>
                    {metAtThisPoint.length > 0 && (
                      <div className="pt-1 mt-1 border-t border-slate-800 space-y-0.5">
                        {metAtThisPoint.map((mg) => (
                          <div
                            key={mg.goal.id}
                            className="flex items-center gap-1.5 text-[11px]"
                            style={{ color: mg.color }}
                          >
                            <span>✓</span>
                            <span>{mg.goal.label} reached</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }}
            />

            {chartStyle === "milestones" ? (
              <>
                <Area
                  type="monotone"
                  dataKey="balance"
                  name="Total Balance"
                  stroke={`url(#${strokeGradId})`}
                  fill={`url(#${fillGradId})`}
                  strokeWidth={3}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="principalPlusContributions"
                  name="Principal + Contributions (No Interest)"
                  stroke="#94a3b8"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
              </>
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="startingPrincipal"
                  name="Starting Balance"
                  stackId="growth"
                  stroke="#94a3b8"
                  fill="#64748b"
                  fillOpacity={0.32}
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeContributions"
                  name="Contributions & Lump Sums"
                  stackId="growth"
                  stroke="#06b6d4"
                  fill="#06b6d4"
                  fillOpacity={0.35}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeInterest"
                  name="Compound Interest"
                  stackId="growth"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.45}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </>
            )}

            {/* Glowing intersection dots where vertical & horizontal goal lines meet */}
            {reachedInHorizon.map((g) => (
              <ReferenceDot
                key={`dot-${g.goal.id}`}
                x={g.reachedMonthIndex as number}
                y={g.goal.targetAmount}
                r={6}
                fill={g.color}
                stroke="#0f172a"
                strokeWidth={2.5}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
