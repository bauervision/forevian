"use client";

import React from "react";
import Link from "next/link";
import { catToSlug } from "@/lib/slug";
import {
  colorForCategory,
  formatMoney,
  formatMoneyCompact,
} from "./chartColors";

export type HeatmapMonth = {
  id: string; // "YYYY-MM"
  shortLabel: string; // "Jan", "Feb", ...
  fullLabel: string; // "January 2026"
  spendByCategory: Record<string, number>;
};

type Props = {
  title?: string;
  subtitle?: string;
  months: HeatmapMonth[];
  categories: string[];
  basePath?: string; // "" or "/demo"
  emptyText?: string;
};

type ScaleMode = "row" | "global";

function heatCellStyle(intensity: number): React.CSSProperties {
  if (intensity <= 0) {
    return { backgroundColor: "rgba(15, 23, 42, 0.55)" };
  }
  // Smooth cyan -> amber -> rose thermal scale on dark background
  if (intensity < 0.35) {
    const a = 0.14 + (intensity / 0.35) * 0.24;
    return {
      backgroundColor: `rgba(6, 182, 212, ${a.toFixed(2)})`,
      borderColor: "rgba(6, 182, 212, 0.25)",
    };
  }
  if (intensity < 0.7) {
    const t = (intensity - 0.35) / 0.35;
    const a = 0.22 + t * 0.28;
    return {
      backgroundColor: `rgba(245, 158, 11, ${a.toFixed(2)})`,
      borderColor: "rgba(245, 158, 11, 0.35)",
    };
  }
  const t = (intensity - 0.7) / 0.3;
  const a = 0.34 + t * 0.38;
  return {
    backgroundColor: `rgba(244, 63, 94, ${a.toFixed(2)})`,
    borderColor: "rgba(244, 63, 94, 0.5)",
  };
}

export default function CategoryHeatmap({
  title = "Spending Heatmap",
  subtitle = "Click any cell to inspect that category for that month",
  months,
  categories,
  basePath = "",
  emptyText = "No monthly data available for heatmap.",
}: Props) {
  const [scaleMode, setScaleMode] = React.useState<ScaleMode>("row");
  const [hovered, setHovered] = React.useState<{
    cat: string;
    month: HeatmapMonth;
    value: number;
    rowTotal: number;
    colTotal: number;
  } | null>(null);

  const computed = React.useMemo(() => {
    const rowTotals = new Map<string, number>();
    const rowMaxes = new Map<string, number>();
    const colTotals = new Map<string, number>();
    let globalMax = 0;
    let grandTotal = 0;

    for (const m of months) {
      let cTot = 0;
      for (const cat of categories) {
        const v = m.spendByCategory[cat] ?? 0;
        cTot += v;
        rowTotals.set(cat, (rowTotals.get(cat) ?? 0) + v);
        if (v > (rowMaxes.get(cat) ?? 0)) rowMaxes.set(cat, v);
        if (v > globalMax) globalMax = v;
      }
      colTotals.set(m.id, cTot);
      grandTotal += cTot;
    }

    const activeCategories = categories
      .filter((cat) => (rowTotals.get(cat) ?? 0) > 0)
      .sort((a, b) => (rowTotals.get(b) ?? 0) - (rowTotals.get(a) ?? 0));

    return {
      activeCategories,
      rowTotals,
      rowMaxes,
      colTotals,
      globalMax,
      grandTotal,
    };
  }, [months, categories]);

  return (
    <section className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Scale mode toggle */}
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScaleMode("row")}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scaleMode === "row"
                  ? "bg-cyan-500 text-slate-950 font-semibold"
                  : "text-slate-300 hover:text-white"
              }`}
              title="Color each row relative to its own peak month so spikes stand out"
            >
              Per-Category Peaks
            </button>
            <button
              type="button"
              onClick={() => setScaleMode("global")}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scaleMode === "global"
                  ? "bg-cyan-500 text-slate-950 font-semibold"
                  : "text-slate-300 hover:text-white"
              }`}
              title="Color all cells against the single highest cell across all categories"
            >
              Overall Hotspots
            </button>
          </div>

          {/* Legend */}
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>Low</span>
            <span
              className="h-3 w-4 rounded"
              style={{ backgroundColor: "rgba(6, 182, 212, 0.24)" }}
            />
            <span
              className="h-3 w-4 rounded"
              style={{ backgroundColor: "rgba(245, 158, 11, 0.36)" }}
            />
            <span
              className="h-3 w-4 rounded"
              style={{ backgroundColor: "rgba(244, 63, 94, 0.62)" }}
            />
            <span>Peak</span>
          </div>
        </div>
      </div>

      {/* Live hover bar */}
      <div className="min-h-[28px] rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2">
        {hovered ? (
          <>
            <div className="flex items-center gap-2 text-slate-200">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: colorForCategory(hovered.cat) }}
              />
              <strong className="text-white">{hovered.cat}</strong>
              <span className="text-slate-400">·</span>
              <span>{hovered.month.fullLabel}</span>
            </div>
            <div className="flex items-center gap-3 tabular-nums">
              <span className="font-semibold text-white">
                {formatMoney(hovered.value)}
              </span>
              {hovered.colTotal > 0 && (
                <span className="text-slate-400">
                  {((hovered.value / hovered.colTotal) * 100).toFixed(1)}% of
                  month
                </span>
              )}
              {hovered.rowTotal > 0 && (
                <span className="text-cyan-300">
                  {((hovered.value / hovered.rowTotal) * 100).toFixed(1)}% of
                  category total
                </span>
              )}
            </div>
          </>
        ) : (
          <span className="text-slate-400">
            Hover over a cell to inspect exact spend and share · Click any cell
            to drill into transactions.
          </span>
        )}
      </div>

      {months.length === 0 || computed.activeCategories.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">
          {emptyText}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-xs">
            <thead>
              <tr className="text-slate-400">
                <th className="sticky left-0 z-10 bg-slate-900 text-left px-2.5 py-2 font-medium min-w-[160px]">
                  Category
                </th>
                {months.map((m) => (
                  <th
                    key={m.id}
                    className="px-1.5 py-2 text-center font-medium min-w-[64px]"
                  >
                    {m.shortLabel}
                  </th>
                ))}
                <th className="px-2.5 py-2 text-right font-medium min-w-[82px]">
                  Total
                </th>
                <th className="px-2.5 py-2 text-right font-medium min-w-[74px]">
                  Avg/mo
                </th>
              </tr>
            </thead>
            <tbody>
              {computed.activeCategories.map((cat) => {
                const rowTotal = computed.rowTotals.get(cat) ?? 0;
                const rowMax = computed.rowMaxes.get(cat) ?? 0;
                const rowAvg = months.length ? rowTotal / months.length : 0;
                const slug = catToSlug(cat);
                return (
                  <tr key={cat}>
                    <td className="sticky left-0 z-10 bg-slate-900/95 px-2.5 py-1.5 font-medium text-slate-100 rounded-lg border border-slate-800/80">
                      <Link
                        href={`${basePath}/dashboard/category/${encodeURIComponent(
                          slug
                        )}`}
                        className="flex items-center gap-2 hover:text-cyan-300 transition-colors"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: colorForCategory(cat) }}
                        />
                        <span className="truncate max-w-[140px]">{cat}</span>
                      </Link>
                    </td>
                    {months.map((m) => {
                      const val = m.spendByCategory[cat] ?? 0;
                      const denom =
                        scaleMode === "row" ? rowMax : computed.globalMax;
                      const intensity =
                        val > 0 && denom > 0 ? Math.min(1, val / denom) : 0;
                      const colTotal = computed.colTotals.get(m.id) ?? 0;
                      const href = `${basePath}/dashboard/category/${encodeURIComponent(
                        slug
                      )}?statement=${encodeURIComponent(m.id)}`;

                      return (
                        <td key={m.id} className="p-0">
                          <Link
                            href={href}
                            onMouseEnter={() =>
                              setHovered({
                                cat,
                                month: m,
                                value: val,
                                rowTotal,
                                colTotal,
                              })
                            }
                            onMouseLeave={() => setHovered(null)}
                            style={heatCellStyle(intensity)}
                            className={[
                              "flex items-center justify-center h-9 px-1.5 rounded-lg border border-slate-800/60 tabular-nums transition-transform duration-100 hover:scale-[1.04] hover:border-cyan-400/80",
                              val > 0
                                ? intensity >= 0.55
                                  ? "text-white font-semibold"
                                  : "text-slate-100"
                                : "text-slate-600",
                            ].join(" ")}
                          >
                            {val > 0 ? formatMoneyCompact(val) : "—"}
                          </Link>
                        </td>
                      );
                    })}
                    <td className="px-2.5 py-1.5 text-right font-semibold text-white tabular-nums">
                      {formatMoneyCompact(rowTotal)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-400 tabular-nums">
                      {formatMoneyCompact(rowAvg)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-700 font-semibold text-slate-200">
                <td className="sticky left-0 z-10 bg-slate-900 px-2.5 py-2 text-slate-300">
                  Monthly Total
                </td>
                {months.map((m) => (
                  <td
                    key={m.id}
                    className="px-1.5 py-2 text-center tabular-nums text-cyan-200"
                  >
                    {formatMoneyCompact(computed.colTotals.get(m.id) ?? 0)}
                  </td>
                ))}
                <td className="px-2.5 py-2 text-right tabular-nums text-white">
                  {formatMoneyCompact(computed.grandTotal)}
                </td>
                <td className="px-2.5 py-2 text-right tabular-nums text-slate-300">
                  {formatMoneyCompact(
                    months.length ? computed.grandTotal / months.length : 0
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
