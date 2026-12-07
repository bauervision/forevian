"use client";

import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import type { CompoundMonthPoint, SavingsGoal } from "@/lib/forecast/compound";
import { formatMoney, formatMoneyCompact } from "./chartColors";

type Props = {
  points: CompoundMonthPoint[];
  goals: SavingsGoal[];
  height?: number;
};

export default function CompoundGrowthChart({
  points,
  goals,
  height = 340,
}: Props) {
  // For longer horizons (> 5 years), sample every 3 or 6 months so the chart stays crisp & snappy
  const sampled = React.useMemo(() => {
    if (points.length <= 61) return points;
    const step = points.length > 180 ? 6 : 3;
    return points.filter(
      (p, idx) =>
        idx === 0 ||
        idx === points.length - 1 ||
        p.monthIndex % step === 0 ||
        p.monthLumpSum > 0
    );
  }, [points]);

  const maxBalance = React.useMemo(
    () => Math.max(1, ...points.map((p) => p.balance)),
    [points]
  );

  // Only draw goal lines that fall near or inside the plotted balance range
  const visibleGoals = React.useMemo(
    () =>
      goals.filter(
        (g) => g.targetAmount > 0 && g.targetAmount <= maxBalance * 1.15
      ),
    [goals, maxBalance]
  );

  const yDomainMax = React.useMemo(() => {
    const goalMax = visibleGoals.reduce(
      (m, g) => Math.max(m, g.targetAmount),
      0
    );
    return Math.ceil(Math.max(maxBalance, goalMax) * 1.05);
  }, [maxBalance, visibleGoals]);

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={sampled}
          margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#1e293b"
            vertical={false}
          />
          <XAxis
            dataKey="dateLabel"
            stroke="#94a3b8"
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            tickLine={false}
            minTickGap={28}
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

          {visibleGoals.map((g) => (
            <ReferenceLine
              key={g.id}
              y={g.targetAmount}
              stroke="#f59e0b"
              strokeDasharray="5 4"
              strokeOpacity={0.85}
              label={{
                value: `${g.label} (${formatMoneyCompact(g.targetAmount)})`,
                position: "insideTopRight",
                fill: "#fcd34d",
                fontSize: 11,
              }}
            />
          ))}

          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload as CompoundMonthPoint | undefined;
              if (!pt) return null;
              return (
                <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl space-y-1 min-w-[220px]">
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
                    <span className="text-emerald-300">Compound Interest</span>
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
                </div>
              );
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 10 }}
            iconType="circle"
          />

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
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
