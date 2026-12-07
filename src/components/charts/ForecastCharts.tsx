"use client";

import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import { formatMoney, formatMoneyCompact } from "./chartColors";

export function BeforeAfterComparisonChart({
  baselineIncome,
  baselineFixed,
  baselineVariable,
  baselineSurplus,
  scenarioIncome,
  scenarioFixed,
  scenarioVariable,
  scenarioSurplus,
  height = 270,
}: {
  baselineIncome: number;
  baselineFixed: number;
  baselineVariable: number;
  baselineSurplus: number;
  scenarioIncome: number;
  scenarioFixed: number;
  scenarioVariable: number;
  scenarioSurplus: number;
  height?: number;
}) {
  const data = [
    {
      metric: "Income",
      Baseline: +baselineIncome.toFixed(2),
      Scenario: +scenarioIncome.toFixed(2),
    },
    {
      metric: "Fixed & Debt",
      Baseline: +baselineFixed.toFixed(2),
      Scenario: +scenarioFixed.toFixed(2),
    },
    {
      metric: "Variable",
      Baseline: +baselineVariable.toFixed(2),
      Scenario: +scenarioVariable.toFixed(2),
    },
    {
      metric: "Surplus",
      Baseline: +baselineSurplus.toFixed(2),
      Scenario: +scenarioSurplus.toFixed(2),
    },
  ];

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#1e293b"
            vertical={false}
          />
          <XAxis
            dataKey="metric"
            stroke="#94a3b8"
            tick={{ fill: "#cbd5e1", fontSize: 12 }}
            tickLine={false}
          />
          <YAxis
            stroke="#94a3b8"
            tick={{ fill: "#94a3b8", fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatMoneyCompact(Number(v))}
            width={62}
          />
          <ReferenceLine y={0} stroke="#475569" strokeDasharray="3 3" />
          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const baseVal = Number(payload[0]?.value ?? 0);
              const scenVal = Number(payload[1]?.value ?? 0);
              const diff = scenVal - baseVal;
              return (
                <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl space-y-1 min-w-[190px]">
                  <div className="font-semibold text-white">{label} / mo</div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Baseline</span>
                    <span className="tabular-nums text-slate-200">
                      {formatMoney(baseVal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-cyan-300">Scenario</span>
                    <span className="tabular-nums font-semibold text-white">
                      {formatMoney(scenVal)}
                    </span>
                  </div>
                  <div className="pt-1 mt-1 border-t border-slate-800 flex justify-between gap-4">
                    <span className="text-slate-400">Change</span>
                    <span
                      className={`tabular-nums font-semibold ${
                        diff === 0
                          ? "text-slate-300"
                          : diff > 0
                            ? "text-emerald-300"
                            : "text-rose-300"
                      }`}
                    >
                      {diff >= 0 ? "+" : ""}
                      {formatMoney(diff)}
                    </span>
                  </div>
                </div>
              );
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
            iconType="circle"
          />
          <Bar
            dataKey="Baseline"
            fill="#64748b"
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
            isAnimationActive={false}
          />
          <Bar
            dataKey="Scenario"
            fill="#06b6d4"
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RunwayProjectionChart({
  data,
  isShortfall,
  height = 270,
}: {
  data: Array<{
    month: string;
    baselineCumulative: number;
    scenarioCumulative: number;
  }>;
  isShortfall: boolean;
  height?: number;
}) {
  const scenColor = isShortfall ? "#f43f5e" : "#10b981";
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#1e293b"
            vertical={false}
          />
          <XAxis
            dataKey="month"
            stroke="#94a3b8"
            tick={{ fill: "#cbd5e1", fontSize: 12 }}
            tickLine={false}
          />
          <YAxis
            stroke="#94a3b8"
            tick={{ fill: "#94a3b8", fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatMoneyCompact(Number(v))}
            width={64}
          />
          <ReferenceLine y={0} stroke="#f43f5e" strokeDasharray="4 4" />
          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const baseVal = Number(payload[0]?.value ?? 0);
              const scenVal = Number(payload[1]?.value ?? 0);
              return (
                <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl space-y-1 min-w-[200px]">
                  <div className="font-semibold text-white">Month: {label}</div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Current Pace</span>
                    <span className="tabular-nums text-slate-200">
                      {formatMoney(baseVal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span
                      className={
                        isShortfall ? "text-rose-300" : "text-emerald-300"
                      }
                    >
                      Scenario Pace
                    </span>
                    <span className="tabular-nums font-semibold text-white">
                      {formatMoney(scenVal)}
                    </span>
                  </div>
                </div>
              );
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
            iconType="circle"
          />
          <Area
            type="monotone"
            dataKey="baselineCumulative"
            name="Current Pace (12-Mo)"
            stroke="#94a3b8"
            fill="#64748b"
            fillOpacity={0.12}
            strokeWidth={2}
            strokeDasharray="5 5"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="scenarioCumulative"
            name="Scenario Pace (12-Mo)"
            stroke={scenColor}
            fill={scenColor}
            fillOpacity={0.22}
            strokeWidth={2.5}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
