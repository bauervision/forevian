// src/components/charts/chartColors.ts

export const CHART_PALETTE = [
  "#06b6d4", // cyan-500
  "#10b981", // emerald-500
  "#f59e0b", // amber-500
  "#f43f5e", // rose-500
  "#a855f7", // purple-500
  "#38bdf8", // sky-400
  "#fb923c", // orange-400
  "#ec4899", // pink-500
  "#84cc16", // lime-500
  "#6366f1", // indigo-500
  "#14b8a6", // teal-500
  "#eab308", // yellow-500
  "#e879f9", // fuchsia-400
  "#22d3ee", // cyan-400
  "#f97316", // orange-500
  "#8b5cf6", // violet-500
] as const;

const NAMED_COLORS: Array<[RegExp, string]> = [
  [/grocer/i, "#22c55e"],
  [/fast\s*food/i, "#f97316"],
  [/dining|restaurant/i, "#f59e0b"],
  [/fuel|gas/i, "#eab308"],
  [/rent|mortgage/i, "#84cc16"],
  [/home|utilit/i, "#38bdf8"],
  [/insurance/i, "#14b8a6"],
  [/subscription/i, "#a855f7"],
  [/shopping/i, "#ec4899"],
  [/amazon/i, "#fb923c"],
  [/starbucks|coffee/i, "#8b5cf6"],
  [/debt|student\s*loan|loan/i, "#f43f5e"],
  [/transfer:\s*sav/i, "#c084fc"],
  [/transfer:\s*inv/i, "#6366f1"],
  [/entertainment|movie|cinema/i, "#e879f9"],
  [/travel|hotel/i, "#0ea5e9"],
  [/doctor|medical|health/i, "#22d3ee"],
  [/member/i, "#2dd4bf"],
  [/cash\s*back/i, "#10b981"],
  [/hair|salon/i, "#f472b6"],
  [/allowance/i, "#4ade80"],
  [/vehicle|city/i, "#60a5fa"],
  [/impulse|misc|uncategorized/i, "#64748b"],
];

function hashIndex(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % CHART_PALETTE.length;
}

export function colorForCategory(name: string, indexFallback?: number): string {
  const n = (name || "").trim();
  for (const [rx, hex] of NAMED_COLORS) {
    if (rx.test(n)) return hex;
  }
  if (typeof indexFallback === "number") {
    return CHART_PALETTE[indexFallback % CHART_PALETTE.length];
  }
  return CHART_PALETTE[hashIndex(n)];
}

export function colorForSpender(who: string, indexFallback = 0): string {
  const w = (who || "").trim().toLowerCase();
  if (w === "me" || w === "mike" || w === "husband") return "#38bdf8"; // sky-400
  if (w === "beth" || w === "wife") return "#e879f9"; // fuchsia-400
  if (w === "joint") return "#10b981"; // emerald-500
  return CHART_PALETTE[indexFallback % CHART_PALETTE.length];
}

export function isTransferOrDebtCategory(name: string): boolean {
  const n = (name || "").trim().toLowerCase();
  return (
    n.startsWith("transfer:") ||
    n === "transfers" ||
    n === "debt" ||
    n === "cash back" ||
    n.includes("transfer")
  );
}

const USD_FULL = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const USD_WHOLE = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function formatMoney(n: number): string {
  return USD_FULL.format(n);
}

export function formatMoneyWhole(n: number): string {
  return USD_WHOLE.format(n);
}

export function formatMoneyCompact(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(2)}k`;
  if (abs === 0) return "$0";
  return `${sign}$${Math.round(abs)}`;
}
