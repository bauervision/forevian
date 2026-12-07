"use client";

import React from "react";
import Link from "next/link";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { formatMoney, formatMoneyCompact } from "./chartColors";

export type DonutDatum = {
  name: string;
  value: number;
  color: string;
  href?: string;
};

type Props = {
  title?: string;
  subtitle?: string;
  data: DonutDatum[];
  maxSlices?: number;
  height?: number;
  emptyText?: string;
  headerRight?: React.ReactNode;
};

export default function SpendDonutChart({
  title,
  subtitle,
  data,
  maxSlices = 10,
  height = 290,
  emptyText = "No spending data in this scope.",
  headerRight,
}: Props) {
  const [activeIdx, setActiveIdx] = React.useState<number | null>(null);
  const [showAll, setShowAll] = React.useState(false);

  const positive = React.useMemo(
    () =>
      data
        .filter((d) => Number.isFinite(d.value) && d.value > 0)
        .sort((a, b) => b.value - a.value),
    [data]
  );

  const total = React.useMemo(
    () => positive.reduce((s, d) => s + d.value, 0),
    [positive]
  );

  const chartSlices = React.useMemo<DonutDatum[]>(() => {
    if (showAll || positive.length <= maxSlices) return positive;
    const head = positive.slice(0, maxSlices);
    const tailSum = positive.slice(maxSlices).reduce((s, d) => s + d.value, 0);
    if (tailSum <= 0) return head;
    return [
      ...head,
      {
        name: `Other (${positive.length - maxSlices})`,
        value: +tailSum.toFixed(2),
        color: "#475569",
      },
    ];
  }, [positive, maxSlices, showAll]);

  const activeItem =
    activeIdx !== null && chartSlices[activeIdx]
      ? chartSlices[activeIdx]
      : null;

  const activePct =
    activeItem && total > 0
      ? ((activeItem.value / total) * 100).toFixed(1)
      : "100";

  return (
    <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5">
      {(title || headerRight) && (
        <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
          <div>
            {title && (
              <h3 className="text-base font-semibold text-white">{title}</h3>
            )}
            {subtitle && (
              <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {positive.length > maxSlices && (
              <button
                type="button"
                onClick={() => {
                  setActiveIdx(null);
                  setShowAll((v) => !v);
                }}
                className="rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                {showAll ? `Top ${maxSlices}` : `Show all (${positive.length})`}
              </button>
            )}
            {headerRight}
          </div>
        </div>
      )}

      {chartSlices.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">
          {emptyText}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          {/* Donut */}
          <div className="md:col-span-5 relative" style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartSlices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="86%"
                  paddingAngle={chartSlices.length > 1 ? 2 : 0}
                  stroke="#0f172a"
                  strokeWidth={2}
                  isAnimationActive={false}
                  onMouseEnter={(_, idx) => setActiveIdx(idx)}
                  onMouseLeave={() => setActiveIdx(null)}
                >
                  {chartSlices.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={entry.color}
                      fillOpacity={
                        activeIdx === null || activeIdx === idx ? 0.95 : 0.35
                      }
                      style={{ cursor: entry.href ? "pointer" : "default" }}
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as DonutDatum;
                    const pct =
                      total > 0 ? ((item.value / total) * 100).toFixed(1) : "0";
                    return (
                      <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3 py-2 text-xs shadow-xl">
                        <div className="flex items-center gap-2 font-semibold text-white">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span>{item.name}</span>
                        </div>
                        <div className="mt-1 text-slate-200 tabular-nums">
                          {formatMoney(item.value)}{" "}
                          <span className="text-slate-400">({pct}%)</span>
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            {/* Center readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 truncate max-w-[130px]">
                {activeItem ? activeItem.name : "Total"}
              </div>
              <div className="text-lg sm:text-xl font-bold text-white tabular-nums mt-0.5">
                {formatMoneyCompact(activeItem ? activeItem.value : total)}
              </div>
              <div className="text-[11px] text-cyan-300/90 tabular-nums">
                {activeItem
                  ? `${activePct}%`
                  : `${positive.length} ${
                      positive.length === 1 ? "bucket" : "buckets"
                    }`}
              </div>
            </div>
          </div>

          {/* Interactive Legend */}
          <div className="md:col-span-7 max-h-[300px] overflow-y-auto pr-1 space-y-1">
            {chartSlices.map((item, idx) => {
              const pct =
                total > 0 ? ((item.value / total) * 100).toFixed(1) : "0.0";
              const isHighlighted = activeIdx === idx;
              const inner = (
                <div
                  onMouseEnter={() => setActiveIdx(idx)}
                  onMouseLeave={() => setActiveIdx(null)}
                  className={[
                    "flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-xs sm:text-sm transition-colors",
                    isHighlighted
                      ? "bg-slate-800/90 text-white"
                      : "hover:bg-slate-800/50 text-slate-200",
                  ].join(" ")}
                >
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate flex-1 font-medium">
                    {item.name}
                  </span>
                  <div className="hidden sm:block w-20 h-1.5 rounded-full bg-slate-800 overflow-hidden shrink-0">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, total > 0 ? (item.value / total) * 100 : 0)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                  <span className="tabular-nums font-semibold text-white w-24 text-right shrink-0">
                    {formatMoney(item.value)}
                  </span>
                  <span className="tabular-nums text-xs text-slate-400 w-12 text-right shrink-0">
                    {pct}%
                  </span>
                </div>
              );

              return item.href ? (
                <Link key={item.name} href={item.href} className="block">
                  {inner}
                </Link>
              ) : (
                <div key={item.name}>{inner}</div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
