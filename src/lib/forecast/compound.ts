// src/lib/forecast/compound.ts

export type CompoundingFrequency = "daily" | "monthly" | "quarterly" | "annual";

export type LumpSumDeposit = {
  id: string;
  label: string;
  amount: number;
  /** 1-based month offset from today (1 = next month / now, 12 = 1 year out) */
  monthOffset: number;
  enabled: boolean;
};

export type SavingsGoal = {
  id: string;
  label: string;
  targetAmount: number;
};

export type CompoundInput = {
  startingBalance: number;
  monthlyContribution: number;
  annualRatePct: number;
  compounding: CompoundingFrequency;
  horizonYears: number;
  /** Optional annual increase % to monthly contribution (default 0) */
  annualContributionStepPct?: number;
  lumpSums: LumpSumDeposit[];
  goals: SavingsGoal[];
  startDate?: Date;
};

export type CompoundMonthPoint = {
  monthIndex: number; // 0..N
  dateLabel: string; // "Dec 2026"
  yearNumber: number; // 0, 1, 2...
  startingPrincipal: number;
  cumulativeContributions: number; // monthly + lump sums (excluding startingBalance)
  cumulativeLumpSums: number;
  cumulativeInterest: number;
  monthContribution: number;
  monthLumpSum: number;
  monthInterest: number;
  balance: number;
};

export type CompoundYearRow = {
  yearNumber: number;
  dateLabel: string;
  startBalance: number;
  yearContributions: number;
  yearLumpSums: number;
  yearInterest: number;
  endBalance: number;
};

export type GoalMilestoneResult = {
  goal: SavingsGoal;
  alreadyMet: boolean;
  reachedMonthIndex: number | null; // null if not reached within 30y search cap
  reachedDateLabel: string | null;
  monthsWithoutLumpSums: number | null;
  monthsSavedByLumpSums: number;
  progressPct: number;
};

export type CompoundResult = {
  monthlyPoints: CompoundMonthPoint[];
  yearlyRows: CompoundYearRow[];
  finalBalance: number;
  startingPrincipal: number;
  totalMonthlyContributions: number;
  totalLumpSums: number;
  totalInterestEarned: number;
  effectiveApyPct: number;
  interestSharePct: number;
  goalResults: GoalMilestoneResult[];
};

function effectiveMonthlyRate(
  annualRatePct: number,
  compounding: CompoundingFrequency
): number {
  const r = Math.max(0, annualRatePct) / 100;
  if (r === 0) return 0;
  switch (compounding) {
    case "daily":
      return Math.pow(1 + r / 365, 365 / 12) - 1;
    case "quarterly":
      return Math.pow(1 + r / 4, 1 / 3) - 1;
    case "annual":
      return Math.pow(1 + r, 1 / 12) - 1;
    case "monthly":
    default:
      return r / 12;
  }
}

export function effectiveApy(
  annualRatePct: number,
  compounding: CompoundingFrequency
): number {
  const r = Math.max(0, annualRatePct) / 100;
  if (r === 0) return 0;
  const n =
    compounding === "daily"
      ? 365
      : compounding === "monthly"
        ? 12
        : compounding === "quarterly"
          ? 4
          : 1;
  return +((Math.pow(1 + r / n, n) - 1) * 100).toFixed(3);
}

function formatMonthOffset(start: Date, monthOffset: number): string {
  const d = new Date(start.getFullYear(), start.getMonth() + monthOffset, 1);
  return d.toLocaleString(undefined, { month: "short", year: "numeric" });
}

function simulateMonths(
  input: CompoundInput,
  totalMonths: number,
  includeLumpSums: boolean
): CompoundMonthPoint[] {
  const start = input.startDate ?? new Date();
  const startBal = Math.max(0, Number(input.startingBalance) || 0);
  const baseMonthly = Math.max(0, Number(input.monthlyContribution) || 0);
  const stepPct = Number(input.annualContributionStepPct) || 0;
  const mRate = effectiveMonthlyRate(input.annualRatePct, input.compounding);

  // Map 1-based monthOffset -> sum of enabled lump sums in that month
  const lumpByMonth = new Map<number, number>();
  if (includeLumpSums) {
    for (const ls of input.lumpSums) {
      if (!ls.enabled || !Number.isFinite(ls.amount) || ls.amount <= 0)
        continue;
      const m = Math.max(1, Math.round(ls.monthOffset || 1));
      lumpByMonth.set(m, (lumpByMonth.get(m) ?? 0) + ls.amount);
    }
  }

  let balance = startBal;
  let cumMonthly = 0;
  let cumLumps = 0;
  let cumInterest = 0;

  const points: CompoundMonthPoint[] = [
    {
      monthIndex: 0,
      dateLabel: formatMonthOffset(start, 0),
      yearNumber: 0,
      startingPrincipal: +startBal.toFixed(2),
      cumulativeContributions: 0,
      cumulativeLumpSums: 0,
      cumulativeInterest: 0,
      monthContribution: 0,
      monthLumpSum: 0,
      monthInterest: 0,
      balance: +startBal.toFixed(2),
    },
  ];

  for (let m = 1; m <= totalMonths; m++) {
    const yearIdx = Math.floor((m - 1) / 12);
    const monthlyContrib =
      stepPct !== 0
        ? baseMonthly * Math.pow(1 + stepPct / 100, yearIdx)
        : baseMonthly;
    const lump = lumpByMonth.get(m) ?? 0;

    // Interest accrues on opening balance + any start-of-month lump sum;
    // monthly contribution earns half-month average or end-of-month (conservative end-of-month)
    const interestBase = balance + lump;
    const monthInterest = interestBase * mRate;

    balance = balance + lump + monthInterest + monthlyContrib;
    cumMonthly += monthlyContrib;
    cumLumps += lump;
    cumInterest += monthInterest;

    points.push({
      monthIndex: m,
      dateLabel: formatMonthOffset(start, m),
      yearNumber: Math.ceil(m / 12),
      startingPrincipal: +startBal.toFixed(2),
      cumulativeContributions: +(cumMonthly + cumLumps).toFixed(2),
      cumulativeLumpSums: +cumLumps.toFixed(2),
      cumulativeInterest: +cumInterest.toFixed(2),
      monthContribution: +monthlyContrib.toFixed(2),
      monthLumpSum: +lump.toFixed(2),
      monthInterest: +monthInterest.toFixed(2),
      balance: +balance.toFixed(2),
    });
  }

  return points;
}

export function runCompoundProjection(input: CompoundInput): CompoundResult {
  const horizonYears = Math.max(
    1,
    Math.min(40, Math.round(input.horizonYears))
  );
  const horizonMonths = horizonYears * 12;

  // Simulate up to max(horizon, 30 years) so goal dates beyond the visible chart window still resolve!
  const searchMonths = Math.max(horizonMonths, 360);
  const fullWithLumps = simulateMonths(input, searchMonths, true);
  const hasEnabledLumps = input.lumpSums.some((l) => l.enabled && l.amount > 0);
  const fullNoLumps = hasEnabledLumps
    ? simulateMonths(input, searchMonths, false)
    : fullWithLumps;

  const monthlyPoints = fullWithLumps.slice(0, horizonMonths + 1);
  const last = monthlyPoints[monthlyPoints.length - 1];

  // Yearly rollup for table
  const yearlyRows: CompoundYearRow[] = [];
  for (let y = 1; y <= horizonYears; y++) {
    const startIdx = (y - 1) * 12;
    const endIdx = y * 12;
    const slice = monthlyPoints.slice(startIdx + 1, endIdx + 1);
    const startBalance = monthlyPoints[startIdx]?.balance ?? 0;
    const endBalance = monthlyPoints[endIdx]?.balance ?? startBalance;
    const yearContributions = slice.reduce(
      (s, p) => s + p.monthContribution,
      0
    );
    const yearLumpSums = slice.reduce((s, p) => s + p.monthLumpSum, 0);
    const yearInterest = slice.reduce((s, p) => s + p.monthInterest, 0);
    yearlyRows.push({
      yearNumber: y,
      dateLabel: monthlyPoints[endIdx]?.dateLabel ?? `Year ${y}`,
      startBalance: +startBalance.toFixed(2),
      yearContributions: +yearContributions.toFixed(2),
      yearLumpSums: +yearLumpSums.toFixed(2),
      yearInterest: +yearInterest.toFixed(2),
      endBalance: +endBalance.toFixed(2),
    });
  }

  // Evaluate milestone goals
  const startBal = Math.max(0, Number(input.startingBalance) || 0);
  const goalResults: GoalMilestoneResult[] = input.goals.map((goal) => {
    const target = Math.max(0, Number(goal.targetAmount) || 0);
    const alreadyMet = startBal >= target && target > 0;
    const hitWith = fullWithLumps.find((p) => p.balance >= target);
    const hitWithout = fullNoLumps.find((p) => p.balance >= target);

    const reachedMonthIndex = hitWith ? hitWith.monthIndex : null;
    const monthsWithoutLumpSums = hitWithout ? hitWithout.monthIndex : null;
    const monthsSavedByLumpSums =
      reachedMonthIndex !== null &&
      monthsWithoutLumpSums !== null &&
      monthsWithoutLumpSums > reachedMonthIndex
        ? monthsWithoutLumpSums - reachedMonthIndex
        : 0;

    return {
      goal,
      alreadyMet,
      reachedMonthIndex,
      reachedDateLabel: hitWith ? hitWith.dateLabel : null,
      monthsWithoutLumpSums,
      monthsSavedByLumpSums,
      progressPct:
        target > 0 ? Math.min(100, +((startBal / target) * 100).toFixed(1)) : 0,
    };
  });

  const totalMonthlyContributions = +(
    last.cumulativeContributions - last.cumulativeLumpSums
  ).toFixed(2);
  const interestSharePct =
    last.balance > 0
      ? +((last.cumulativeInterest / last.balance) * 100).toFixed(1)
      : 0;

  return {
    monthlyPoints,
    yearlyRows,
    finalBalance: last.balance,
    startingPrincipal: last.startingPrincipal,
    totalMonthlyContributions,
    totalLumpSums: last.cumulativeLumpSums,
    totalInterestEarned: last.cumulativeInterest,
    effectiveApyPct: effectiveApy(input.annualRatePct, input.compounding),
    interestSharePct,
    goalResults,
  };
}
