"use client";

import React from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  AreaChart,
  Area,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import {
  colorForCategory,
  formatMoney,
  formatMoneyCompact,
} from "./chartColors";

export type CategoryTrendRow = {
  monthKey: string;
  monthLabel: string;
  [category: string]: string | number;
};

export type CashFlowMonthRow = {
  monthKey: string;
  monthLabel: string;
  deposits: number;
  trueSpend: number;
  transfersAndDebt: number;
  net: number;
};

export function MultiCategoryTrendChart({
  data,
  categories,
  mode,
  height = 340,
}: {
  data: CategoryTrendRow[];
  categories: string[];
  mode: "line" | "bar" | "area";
  height?: number;
}) {
  if (!data.length || !categories.length) {
    return (
      <div className="py-12 text-center text-sm text-slate-400">
        Select one or more categories above to plot their monthly trend.
      </div>
    );
  }

  const tooltip = (
    <Tooltip
      content={({ active, payload, label }) => {
        if (!active || !payload?.length) return null;
        const sorted = [...payload]
          .filter((p) => Number(p.value ?? 0) > 0)
          .sort((a, b) => Number(b.value ?? 0) - Number(a.value ?? 0));
        const sum = sorted.reduce((s, p) => s + Number(p.value ?? 0), 0);
        return (
          <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl min-w-[190px]">
            <div className="font-semibold text-white mb-1.5">{label}</div>
            {sorted.length === 0 ? (
              <div className="text-slate-400">$0.00</div>
            ) : (
              <div className="space-y-1">
                {sorted.map((p) => (
                  <div
                    key={String(p.name)}
                    className="flex items-center justify-between gap-4"
                  >
                    <span className="flex items-center gap-1.5 text-slate-200 truncate max-w-[140px]">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="tabular-nums font-medium text-white">
                      {formatMoney(Number(p.value ?? 0))}
                    </span>
                  </div>
                ))}
                {sorted.length > 1 && (
                  <div className="pt-1 mt-1 border-t border-slate-800 flex items-center justify-between font-semibold text-cyan-200">
                    <span>Selected Total</span>
                    <span className="tabular-nums">{formatMoney(sum)}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }}
    />
  );

  const commonAxis = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
      <XAxis
        dataKey="monthLabel"
        stroke="#94a3b8"
        tick={{ fill: "#94a3b8", fontSize: 12 }}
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
      {tooltip}
      <Legend
        wrapperStyle={{ fontSize: 12, paddingTop: 10 }}
        iconType="circle"
      />
    </>
  );

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        {mode === "bar" ? (
          <BarChart
            data={data}
            margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
          >
            {commonAxis}
            {categories.map((cat, idx) => (
              <Bar
                key={cat}
                dataKey={cat}
                stackId="spend"
                fill={colorForCategory(cat, idx)}
                radius={idx === categories.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        ) : mode === "area" ? (
          <AreaChart
            data={data}
            margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
          >
            {commonAxis}
            {categories.map((cat, idx) => {
              const c = colorForCategory(cat, idx);
              return (
                <Area
                  key={cat}
                  type="monotone"
                  dataKey={cat}
                  stackId="spend"
                  stroke={c}
                  fill={c}
                  fillOpacity={0.28}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              );
            })}
          </AreaChart>
        ) : (
          <LineChart
            data={data}
            margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
          >
            {commonAxis}
            {categories.map((cat, idx) => (
              <Line
                key={cat}
                type="monotone"
                dataKey={cat}
                stroke={colorForCategory(cat, idx)}
                strokeWidth={2.5}
                dot={{ r: 3.5, strokeWidth: 1.5 }}
                activeDot={{ r: 5.5 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function MonthlyCashFlowChart({
  data,
  height = 300,
}: {
  data: CashFlowMonthRow[];
  height?: number;
}) {
  if (!data.length) {
    return (
      <div className="py-10 text-center text-sm text-slate-400">
        No monthly cash flow data available.
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#1e293b"
            vertical={false}
          />
          <XAxis
            dataKey="monthLabel"
            stroke="#94a3b8"
            tick={{ fill: "#94a3b8", fontSize: 12 }}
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
          <ReferenceLine y={0} stroke="#475569" strokeDasharray="3 3" />
          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]?.payload as CashFlowMonthRow | undefined;
              if (!row) return null;
              return (
                <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl space-y-1 min-w-[200px]">
                  <div className="font-semibold text-white mb-1">{label}</div>
                  <div className="flex justify-between gap-4">
                    <span className="text-emerald-300">Deposits</span>
                    <span className="tabular-nums font-medium text-white">
                      {formatMoney(row.deposits)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-rose-300">True Spend</span>
                    <span className="tabular-nums font-medium text-white">
                      {formatMoney(row.trueSpend)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-purple-300">
                      Transfers &amp; Debt
                    </span>
                    <span className="tabular-nums font-medium text-white">
                      {formatMoney(row.transfersAndDebt)}
                    </span>
                  </div>
                  <div className="pt-1 mt-1 border-t border-slate-800 flex justify-between gap-4 font-semibold">
                    <span className="text-cyan-300">Net Cash Flow</span>
                    <span
                      className={`tabular-nums ${
                        row.net >= 0 ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {formatMoney(row.net)}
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
            dataKey="deposits"
            name="Deposits"
            fill="#10b981"
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
            isAnimationActive={false}
          />
          <Bar
            dataKey="trueSpend"
            name="True Spend"
            fill="#f43f5e"
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
            isAnimationActive={false}
          />
          <Bar
            dataKey="transfersAndDebt"
            name="Transfers & Debt"
            fill="#a855f7"
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="net"
            name="Net"
            stroke="#22d3ee"
            strokeWidth={2.5}
            dot={{ r: 3.5 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
