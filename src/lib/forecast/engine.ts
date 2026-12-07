// src/lib/forecast/engine.ts
import { isTransferOrDebtCategory } from "@/components/charts/chartColors";

export type ForecastTx = {
  id: string;
  date?: string;
  description?: string;
  amount: number;
  category?: string;
  categoryOverride?: string;
};

export type ForecastStatement = {
  id: string;
  stmtYear: number;
  stmtMonth: number;
  label?: string;
  cachedTx?: ForecastTx[];
};

export type DetectedIncomeSource = {
  id: string;
  rawKey: string;
  label: string;
  depositCount: number;
  monthsActive: number;
  avgDeposit: number;
  monthlyAvg: number; // total / totalMonthsInYear
  activeMonthlyAvg: number; // total / monthsActive (true run-rate when active)
  annualTotal: number;
  frequency: "Bi-weekly" | "Semi-monthly" | "Monthly" | "Periodic";
  isRecurring: boolean;
  isInternalTransfer: boolean;
  sampleDescription: string;
};

export type CustomIncomeSource = {
  id: string;
  label: string;
  amount: number;
  cadence: "monthly" | "biweekly" | "semimonthly" | "annual";
  enabled: boolean;
};

export type CategoryBaseline = {
  category: string;
  group: "fixed" | "variable" | "transfer";
  monthlyAvg: number;
  annualTotal: number;
  monthsPresent: number;
};

export type ForecastBaseline = {
  year: number;
  monthCount: number;
  incomeSources: DetectedIncomeSource[];
  otherDepositsMonthlyAvg: number;
  categories: CategoryBaseline[];
  baselineMonthlyIncome: number; // recurring sources
  baselineMonthlyAllDeposits: number;
  baselineFixedMonthly: number;
  baselineVariableMonthly: number;
  baselineTransfersMonthly: number;
};

export type ScenarioInput = {
  /** sourceId -> enabled (default true for recurring sources) */
  enabledSources: Record<string, boolean>;
  /** sourceId -> scale % (default 100, e.g. 50 for half-time) */
  sourceScalePct: Record<string, number>;
  /** Optional include non-recurring / other deposits */
  includeOtherDeposits: boolean;
  /** Hypothetical added income sources */
  customIncomes: CustomIncomeSource[];
  /** category -> scale % (default 100, e.g. 75 = trim 25%) */
  categoryScalePct: Record<string, number>;
  /** Monthly savings/investing target ($/mo) */
  monthlySavingsGoal: number;
  /** Optional starting cash reserve for runway chart */
  startingReserve: number;
};

export type ScenarioResult = {
  projectedMonthlyIncome: number;
  incomeDeltaMonthly: number;
  incomeDeltaPct: number;
  projectedFixedMonthly: number;
  projectedVariableMonthly: number;
  projectedLivingSpendMonthly: number;
  livingSpendDeltaMonthly: number;
  /** Income minus True Living Spend (fixed + variable, before savings transfers) */
  monthlySurplus: number;
  annualSurplus: number;
  /** Surplus minus monthlySavingsGoal */
  monthlyAfterGoal: number;
  savingsRatePct: number;
  verdict: "comfortable" | "tight" | "shortfall";
  verdictTitle: string;
  verdictDetail: string;
  /** Suggested top variable categories to trim if tight/shortfall */
  trimSuggestions: Array<{
    category: string;
    currentMonthly: number;
    suggestedTrimPct: number;
    monthlySavings: number;
  }>;
  projection12Months: Array<{
    month: string;
    baselineCumulative: number;
    scenarioCumulative: number;
    scenarioMonthlyNet: number;
  }>;
};

const INTERNAL_TRANSFER_RX =
  /\b(online\s*transfer\s*from|transfer\s*from|xfer\s*from|from\s*savings|internal\s*transfer|mobile\s*deposit|atm\s*deposit|cash\s*back|refund|reversal|return\s*credit|interest\s*payment|credit\s*interest|zelle\s*from|venmo\s*cashout)\b/i;

const FIXED_CATEGORY_RX =
  /^(rent\/mortgage|home\/utilities|insurance|debt|student\s*loans?|vehicle\/city|doctors|memberships|subscriptions|tax|homeschool|childcare|tuition)/i;

/**
 * Clean a raw bank deposit description into a stable employer/source key and human label.
 * Handles Wells Fargo ACH/Direct Deposit patterns like:
 *   "Acme Corp Direct Dep 260115 00012345 Bauer Michael"
 *   "VACP Treas 310 XXVA Benef 010126"
 */
export function normalizeDepositSource(desc: string): {
  key: string;
  label: string;
  isInternalTransfer: boolean;
} {
  const raw = String(desc || "").trim();
  const isInternalTransfer = INTERNAL_TRANSFER_RX.test(raw);

  // Strip trailing ACH metadata blocks (Indn:, Co ID:, ID:, Ref #, Trace, dates)
  let cleaned = raw
    .replace(/^\s*\d{1,2}\/\d{1,2}\s+/, "")
    .replace(
      /\b(?:indn|co\s*id|id|ref\s*#?|trace|sec|ppd|ccd|ctx|web)\s*[:#]?\s*.*$/i,
      ""
    )
    .replace(
      /\b(?:direct\s*dep(?:osit)?|payroll|ach\s*credit|dir\s*dep|salary|wages|edeposit|e\s*deposit|payments?)\b.*$/i,
      ""
    )
    .replace(/\b\d{6,}\b/g, " ")
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ")
    .replace(/[#*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // If stripping payroll keywords left empty (e.g. "Payroll Deposit 12345"), keep cleaned raw prefix
  if (cleaned.length < 3) {
    cleaned = raw
      .replace(/^\s*\d{1,2}\/\d{1,2}\s+/, "")
      .replace(/\b\d{4,}\b/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 36);
  }

  // Keep up to first 4 meaningful words so slight suffix changes still group together
  const words = cleaned
    .split(" ")
    .filter((w) => w && !/^\d+$/.test(w))
    .slice(0, 4);

  const label = words
    .join(" ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();

  const key = words
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

  return {
    key: key || "deposit_other",
    label: label || "Deposit",
    isInternalTransfer,
  };
}

export function customIncomeMonthly(src: CustomIncomeSource): number {
  if (!src.enabled || !Number.isFinite(src.amount) || src.amount <= 0) return 0;
  switch (src.cadence) {
    case "biweekly":
      return (src.amount * 26) / 12;
    case "semimonthly":
      return src.amount * 2;
    case "annual":
      return src.amount / 12;
    default:
      return src.amount;
  }
}

export function classifyExpenseGroup(
  category: string
): "fixed" | "variable" | "transfer" {
  if (isTransferOrDebtCategory(category)) {
    // Keep Debt / Student Loans in fixed obligations if explicitly debt-named?
    // Actually keep Debt in fixed obligations so dropping a job MUST still pay debt!
    const low = category.trim().toLowerCase();
    if (low === "debt" || low.includes("loan")) return "fixed";
    return "transfer";
  }
  if (FIXED_CATEGORY_RX.test(category.trim())) return "fixed";
  return "variable";
}

export function buildForecastBaseline(
  statements: ForecastStatement[],
  year: number
): ForecastBaseline {
  const yearStmts = statements
    .filter(
      (s) =>
        s &&
        s.stmtYear === year &&
        Array.isArray(s.cachedTx) &&
        s.cachedTx.length > 0
    )
    .sort((a, b) => a.stmtMonth - b.stmtMonth);

  const monthCount = Math.max(1, yearStmts.length);

  type SourceAcc = {
    rawKey: string;
    label: string;
    isInternalTransfer: boolean;
    total: number;
    count: number;
    months: Set<number>;
    sampleDescription: string;
  };

  const sourceMap = new Map<string, SourceAcc>();
  const catTotals = new Map<string, { total: number; months: Set<number> }>();

  for (const stmt of yearStmts) {
    const txs = stmt.cachedTx ?? [];
    for (const tx of txs) {
      const amt = Number(tx.amount ?? 0);
      if (!Number.isFinite(amt) || amt === 0) continue;

      if (amt > 0) {
        const { key, label, isInternalTransfer } = normalizeDepositSource(
          tx.description || ""
        );
        const acc = sourceMap.get(key) ?? {
          rawKey: key,
          label,
          isInternalTransfer,
          total: 0,
          count: 0,
          months: new Set<number>(),
          sampleDescription: tx.description || "",
        };
        acc.total += amt;
        acc.count += 1;
        acc.months.add(stmt.stmtMonth);
        sourceMap.set(key, acc);
      } else {
        const ov = (tx.categoryOverride ?? "").trim();
        const cat =
          (ov && ov.toLowerCase() !== "uncategorized"
            ? ov
            : (tx.category ?? "Uncategorized")
          ).trim() || "Uncategorized";
        const cur = catTotals.get(cat) ?? {
          total: 0,
          months: new Set<number>(),
        };
        cur.total += Math.abs(amt);
        cur.months.add(stmt.stmtMonth);
        catTotals.set(cat, cur);
      }
    }
  }

  const allSources: DetectedIncomeSource[] = Array.from(sourceMap.values())
    .map((acc) => {
      const monthsActive = Math.max(1, acc.months.size);
      const depositsPerActiveMonth = acc.count / monthsActive;
      let frequency: DetectedIncomeSource["frequency"] = "Periodic";
      if (monthsActive >= 2) {
        if (depositsPerActiveMonth >= 1.95) frequency = "Bi-weekly";
        else if (depositsPerActiveMonth >= 1.5) frequency = "Semi-monthly";
        else if (depositsPerActiveMonth >= 0.8) frequency = "Monthly";
      }
      const monthlyAvg = acc.total / monthCount;
      const activeMonthlyAvg = acc.total / monthsActive;
      // Consider a source "recurring income" if it's not an internal transfer,
      // appears in at least 2 months (or >= $500 if only 1 month imported), and averages >= $250/mo
      const isRecurring =
        !acc.isInternalTransfer &&
        ((monthsActive >= 2 && activeMonthlyAvg >= 250) ||
          (monthCount === 1 && acc.total >= 500));

      return {
        id: `src_${acc.rawKey}`,
        rawKey: acc.rawKey,
        label: acc.label,
        depositCount: acc.count,
        monthsActive,
        avgDeposit: +(acc.total / acc.count).toFixed(2),
        monthlyAvg: +monthlyAvg.toFixed(2),
        activeMonthlyAvg: +activeMonthlyAvg.toFixed(2),
        annualTotal: +acc.total.toFixed(2),
        frequency,
        isRecurring,
        isInternalTransfer: acc.isInternalTransfer,
        sampleDescription: acc.sampleDescription,
      };
    })
    .sort((a, b) => b.annualTotal - a.annualTotal);

  const recurringSources = allSources.filter((s) => s.isRecurring);
  const otherDepositsTotal = allSources
    .filter((s) => !s.isRecurring && !s.isInternalTransfer)
    .reduce((sum, s) => sum + s.annualTotal, 0);

  const categories: CategoryBaseline[] = Array.from(catTotals.entries())
    .map(([category, acc]) => ({
      category,
      group: classifyExpenseGroup(category),
      monthlyAvg: +(acc.total / monthCount).toFixed(2),
      annualTotal: +acc.total.toFixed(2),
      monthsPresent: acc.months.size,
    }))
    .sort((a, b) => b.monthlyAvg - a.monthlyAvg);

  const baselineMonthlyIncome = +recurringSources
    .reduce((s, x) => s + x.monthlyAvg, 0)
    .toFixed(2);
  const otherDepositsMonthlyAvg = +(otherDepositsTotal / monthCount).toFixed(2);
  const baselineMonthlyAllDeposits = +(
    baselineMonthlyIncome + otherDepositsMonthlyAvg
  ).toFixed(2);

  const baselineFixedMonthly = +categories
    .filter((c) => c.group === "fixed")
    .reduce((s, c) => s + c.monthlyAvg, 0)
    .toFixed(2);
  const baselineVariableMonthly = +categories
    .filter((c) => c.group === "variable")
    .reduce((s, c) => s + c.monthlyAvg, 0)
    .toFixed(2);
  const baselineTransfersMonthly = +categories
    .filter((c) => c.group === "transfer")
    .reduce((s, c) => s + c.monthlyAvg, 0)
    .toFixed(2);

  return {
    year,
    monthCount,
    incomeSources: recurringSources,
    otherDepositsMonthlyAvg,
    categories,
    baselineMonthlyIncome,
    baselineMonthlyAllDeposits,
    baselineFixedMonthly,
    baselineVariableMonthly,
    baselineTransfersMonthly,
  };
}

export function evaluateScenario(
  baseline: ForecastBaseline,
  input: ScenarioInput
): ScenarioResult {
  const baseIncome = input.includeOtherDeposits
    ? baseline.baselineMonthlyAllDeposits
    : baseline.baselineMonthlyIncome;

  let projectedMonthlyIncome = 0;
  for (const src of baseline.incomeSources) {
    const enabled = input.enabledSources[src.id] ?? true;
    if (!enabled) continue;
    const scale = (input.sourceScalePct[src.id] ?? 100) / 100;
    // Use monthlyAvg so 12-month annualized figures match real YTD cash flow
    projectedMonthlyIncome += src.monthlyAvg * scale;
  }
  if (input.includeOtherDeposits) {
    projectedMonthlyIncome += baseline.otherDepositsMonthlyAvg;
  }
  for (const custom of input.customIncomes) {
    projectedMonthlyIncome += customIncomeMonthly(custom);
  }
  projectedMonthlyIncome = +projectedMonthlyIncome.toFixed(2);

  const incomeDeltaMonthly = +(projectedMonthlyIncome - baseIncome).toFixed(2);
  const incomeDeltaPct =
    baseIncome > 0 ? +((incomeDeltaMonthly / baseIncome) * 100).toFixed(1) : 0;

  let projectedFixedMonthly = 0;
  let projectedVariableMonthly = 0;
  const variableAdjusted: Array<{ category: string; monthly: number }> = [];

  for (const cat of baseline.categories) {
    if (cat.group === "transfer") continue;
    const scale = (input.categoryScalePct[cat.category] ?? 100) / 100;
    const adjusted = cat.monthlyAvg * scale;
    if (cat.group === "fixed") {
      projectedFixedMonthly += adjusted;
    } else {
      projectedVariableMonthly += adjusted;
      variableAdjusted.push({ category: cat.category, monthly: adjusted });
    }
  }

  projectedFixedMonthly = +projectedFixedMonthly.toFixed(2);
  projectedVariableMonthly = +projectedVariableMonthly.toFixed(2);
  const projectedLivingSpendMonthly = +(
    projectedFixedMonthly + projectedVariableMonthly
  ).toFixed(2);
  const baselineLivingSpend =
    baseline.baselineFixedMonthly + baseline.baselineVariableMonthly;
  const livingSpendDeltaMonthly = +(
    projectedLivingSpendMonthly - baselineLivingSpend
  ).toFixed(2);

  const monthlySurplus = +(
    projectedMonthlyIncome - projectedLivingSpendMonthly
  ).toFixed(2);
  const annualSurplus = +(monthlySurplus * 12).toFixed(2);
  const monthlyAfterGoal = +(
    monthlySurplus - Math.max(0, input.monthlySavingsGoal || 0)
  ).toFixed(2);
  const savingsRatePct =
    projectedMonthlyIncome > 0
      ? +((monthlySurplus / projectedMonthlyIncome) * 100).toFixed(1)
      : 0;

  let verdict: ScenarioResult["verdict"] = "comfortable";
  let verdictTitle = "Comfortable Margin";
  let verdictDetail = `You still clear ${savingsRatePct.toFixed(
    1
  )}% of projected income above all living expenses and debt obligations.`;

  if (monthlySurplus < 0) {
    verdict = "shortfall";
    verdictTitle = "Monthly Shortfall";
    verdictDetail = `Living expenses exceed projected income by $${Math.abs(
      monthlySurplus
    ).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}/mo. Trim variable categories or add supplemental income to close the gap.`;
  } else if (savingsRatePct < 15 || monthlyAfterGoal < 0) {
    verdict = "tight";
    verdictTitle = "Workable, But Tight";
    verdictDetail =
      monthlyAfterGoal < 0
        ? `Living expenses are covered, but you are $${Math.abs(
            monthlyAfterGoal
          ).toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}/mo short of your savings/investing goal.`
        : `Living expenses are covered with a ${savingsRatePct.toFixed(
            1
          )}% margin — trimming a couple variable categories would give you a 15%+ safety cushion.`;
  }

  // Build top 3 variable trim suggestions
  const trimSuggestions = variableAdjusted
    .filter((v) => v.monthly >= 150)
    .sort((a, b) => b.monthly - a.monthly)
    .slice(0, 3)
    .map((v) => {
      const suggestedTrimPct = 25;
      return {
        category: v.category,
        currentMonthly: +v.monthly.toFixed(2),
        suggestedTrimPct,
        monthlySavings: +(v.monthly * (suggestedTrimPct / 100)).toFixed(2),
      };
    });

  // 12-month cumulative reserve projection
  const baselineMonthlySurplus = baseIncome - baselineLivingSpend;
  const start = Number.isFinite(input.startingReserve)
    ? input.startingReserve
    : 0;
  const now = new Date();
  const projection12Months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() + i + 1, 1);
    const label = d.toLocaleString(undefined, { month: "short" });
    return {
      month: label,
      baselineCumulative: +(start + baselineMonthlySurplus * (i + 1)).toFixed(
        2
      ),
      scenarioCumulative: +(start + monthlySurplus * (i + 1)).toFixed(2),
      scenarioMonthlyNet: monthlySurplus,
    };
  });

  return {
    projectedMonthlyIncome,
    incomeDeltaMonthly,
    incomeDeltaPct,
    projectedFixedMonthly,
    projectedVariableMonthly,
    projectedLivingSpendMonthly,
    livingSpendDeltaMonthly,
    monthlySurplus,
    annualSurplus,
    monthlyAfterGoal,
    savingsRatePct,
    verdict,
    verdictTitle,
    verdictDetail,
    trimSuggestions,
    projection12Months,
  };
}
