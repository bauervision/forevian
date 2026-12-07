// components/ImportStatementWizard.tsx
"use client";

import * as React from "react";
import { CheckCircle2, FileText, FileUp, Loader2 } from "lucide-react";
import { useAliases } from "@/app/providers/AliasesProvider";
import { applyAlias as applyLegacyAlias } from "@/lib/aliases";
import type { TxRow } from "@/lib/types";
import type {
  ParsedStatementResponse,
  ParsedStatementTransaction,
} from "@/lib/import/serverParse";
import { useImportProfile } from "@/lib/import/store";
import {
  readIndex,
  upsertStatement,
  emptyStatement,
  makeId,
  monthLabel,
  type StatementSnapshot,
  writeCurrentId,
} from "@/lib/statements";
import { normalizePageText, NORMALIZER_VERSION } from "@/lib/textNormalizer";
import { rebuildFromPages } from "@/lib/import/reconcile";
import {
  readCatRules,
  applyCategoryRulesTo,
  backfillCategoryRulesFromStatements,
} from "@/lib/categoryRules";
import { keyForTx, readOverrides } from "@/lib/overrides";
import { useSpenders } from "@/lib/spenders";
import { normalizeToCanonical } from "@/lib/categories/normalization";

// polarity rules
import {
  readPolarityRules,
  upsertPolarityRule,
  removePolarityRule,
  applyPolarityRulesTo,
  makePatternFromDesc,
  type PolarityRule,
} from "@/lib/polarityRules";
import { useCategories } from "@/app/providers/CategoriesProvider";
import { catToSlug } from "@/lib/slug";
import { ensureCategoryRulesSeededOnce } from "@/lib/categoryRules/seed";
import {
  findFirstDateToken,
  moneyTokens,
  pickAmount,
  stripOnce,
} from "@/lib/import/run";

/* ---------- local UI helpers ---------- */

// tiny ensure function here as well (local mirror)
function useEnsureCategoryExistsLocal() {
  const { categories, setAll } = useCategories();
  return React.useCallback(
    (label: string) => {
      const name = (label || "").trim();
      if (!name) return;
      const exists = categories.some(
        (c) => c.name.toLowerCase() === name.toLowerCase()
      );
      if (exists) return;
      setAll([
        ...categories,
        {
          id:
            crypto.randomUUID?.() ??
            `cat-${Math.random().toString(36).slice(2)}`,
          name,
          icon: "🗂️",
          color: "#475569",
          hint: "",
          slug: catToSlug(name),
        },
      ]);
    },
    [categories, setAll]
  );
}

function tokenize(desc: string): string[] {
  return (desc || "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

const DEPOSIT_AND_SETS: string[][] = [
  ["DIRECT", "DEPOSIT"],
  ["DIR", "DEP"],
  ["ACH", "CREDIT"],
  ["PPD", "CREDIT"],
  ["PAYROLL", "DEPOSIT"],
  ["ADP", "PAYROLL"],
  ["INTUIT", "PAYROLL"],
  ["IBM", "PAYMENTS"],
  ["PAYROLL"],
  ["SALARY"],
  ["WAGES"],
  ["STIMULUS"],
  ["TREAS", "COMPENSATION"],
];

const STRONG_DEPOSIT_SINGLE = new Set([
  "EDEPOSIT",
  "REFUND",
  "RETURN",
  "REVERSAL",
  "INTEREST",
  "TREAS",
  "COMPENSATION",
  "BENEFIT",
  "PAYCHECK",
]);

function last4OrNull(v: any): string | null {
  const s = String(v ?? "")
    .replace(/\D/g, "")
    .slice(-4);
  return /^\d{4}$/.test(s) && s !== "0000" ? s : null;
}

const canon = (l4: string | number) =>
  String(l4 ?? "")
    .replace(/\D/g, "")
    .slice(-4)
    .padStart(4, "0");

function Panel(props: React.HTMLAttributes<HTMLDivElement>) {
  const { className = "", ...rest } = props;
  return (
    <section
      className={`rounded-2xl border border-slate-700 bg-slate-900 ${className}`}
      {...rest}
    />
  );
}

function ToolbarButton({
  children,
  onClick,
  disabled,
  variant = "default",
  type = "button",
  className = "",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  variant?: "default" | "danger" | "primary";
  className?: string;
}) {
  const base =
    "inline-flex items-center px-3 py-2 rounded-2xl border text-sm " +
    "bg-slate-900 border-slate-700 hover:bg-slate-800 " +
    "focus:outline-none focus:ring-2 focus:ring-emerald-500/60 " +
    "disabled:opacity-50 whitespace-normal break-words text-left";
  const danger =
    "border-rose-500/70 text-rose-300 hover:bg-rose-900/20 focus:ring-rose-500/50";
  const primary =
    "bg-cyan-500 text-slate-100 border-cyan-400 hover:bg-cyan-400 font-semibold";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={[
        base,
        variant === "danger" ? danger : "",
        variant === "primary" ? primary : "",
        className,
      ].join(" ")}
    >
      {children}
    </button>
  );
}

const fmtUSD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (n: number) => fmtUSD.format(n);

/* ---------- types ---------- */

type WizardProps = {
  open: boolean;
  onClose: () => void;
  onDone?: (statementId: string) => void;
  seedYear?: number;
  seedMonth?: number;
};

type InputsModel = {
  beginningBalance: number;
  totalDeposits: number;
  totalWithdrawals: number;
};

function prevMonth(year: number, month: number) {
  return month === 1
    ? { year: year - 1, month: 12 }
    : { year, month: month - 1 };
}

/* ---------- polarity suspicion heuristics ---------- */

function sigFromDesc(desc: string): string {
  const toks = tokenize(desc).filter((w) => !/^\d+$/.test(w));
  return toks.join(" ");
}

function learnDominantSigns(
  past: Array<{ description?: string; amount?: number }>
) {
  const map = new Map<string, { pos: number; neg: number }>();
  for (const t of past) {
    const s = sigFromDesc(t.description || "");
    if (!s) continue;
    const entry = map.get(s) || { pos: 0, neg: 0 };
    (t.amount ?? 0) >= 0 ? entry.pos++ : entry.neg++;
    map.set(s, entry);
  }
  return map;
}

function suspectPolarity(t: { description: string; amount: number }) {
  const amt = +(t.amount ?? 0);
  const d = (t.description || "").toUpperCase();

  // Explicit outgoing transfers / purchases are never deposit false-positives
  if (
    amt < 0 &&
    /\b(ONLINE\s+TRANSFER\s+TO|TRANSFER\s+TO|ZELLE\s+TO|PURCHASE\s+AUTHORIZED|RECURRING\s+PAYMENT)\b/.test(
      d
    )
  ) {
    return null;
  }

  const depositHints = [
    "DEPOSIT",
    "EDEPOSIT",
    "BRANCH",
    "PURCHASE RETURN",
    "RETURN AUTHORIZED",
    "REFUND",
    "PAYPAL TRANSFER",
    "PAYPAL CASHBACK",
    "VACP",
    "TREAS",
    "ACH CREDIT",
    "WT",
    "WIRE",
    "FED#",
    "PAYING AGENT",
    "HOLDINGPMT",
    "INTEREST",
    "VA COMPENSATION",
  ];
  const withdrawalHints = [
    "PAYMENT TO",
    "ACH DEBIT",
    "WITHDRAWAL",
    "CASH APP PAYMENT",
    "ZELLE PAYMENT",
    "CARD PURCHASE",
  ];
  const isDepositishOld = depositHints.some((h) => d.includes(h));
  const isWithdrawalishOld = withdrawalHints.some((h) => d.includes(h));

  const toks = tokenize(d);
  const hasToken = (x: string) => toks.includes(x);
  const matchesAndSet = DEPOSIT_AND_SETS.some((set) => set.every(hasToken));
  const hasStrongSingle = toks.some((t) => STRONG_DEPOSIT_SINGLE.has(t));

  const depositish = isDepositishOld || matchesAndSet || hasStrongSingle;

  if (amt > 0 && isWithdrawalishOld)
    return "Positive but reads like withdrawal";
  if (amt < 0 && depositish) return "Negative but reads like deposit (tokens)";
  if (depositish && amt < 0) return "Deposit keywords with negative sign";
  if (d.includes("RETURN") && amt < 0) return "Return/refund usually credit";

  return null;
}

function flipAmountSign(n: number) {
  return +(n * -1).toFixed(2);
}

/* ---------- component ---------- */

export default function ImportStatementWizard({
  open,
  onClose,
  onDone,
  seedYear,
  seedMonth,
}: WizardProps) {
  const {
    map: spenderMap,
    singleUser,
    ready: spendersReady,
    setSpender,
  } = useSpenders();
  const { profile } = useImportProfile();
  const { applyAlias: applyMerchantAlias } = useAliases();
  const applyAlias = React.useCallback(
    (desc: string) => applyMerchantAlias(desc) || applyLegacyAlias(desc),
    [applyMerchantAlias]
  );

  const ensureLocal = useEnsureCategoryExistsLocal();
  React.useEffect(() => {
    if (!open) return;
    ensureCategoryRulesSeededOnce();
  }, [open]);

  // scope key for polarity rules
  const scopedKey = React.useMemo(() => {
    const pid =
      (profile as any)?.id ||
      (profile as any)?.uid ||
      (profile as any)?.email ||
      (profile as any)?.name;
    return typeof pid === "string" && pid.trim() ? `user:${pid}` : "default";
  }, [profile]);

  const now = new Date();
  const [step, setStep] = React.useState<1 | 2 | 3 | 4>(1);

  // Step 1 fields
  const [stmtYear, setStmtYear] = React.useState<number>(
    seedYear ?? now.getFullYear()
  );
  const [stmtMonth, setStmtMonth] = React.useState<number>(
    seedMonth ?? now.getMonth() + 1
  );
  const [inputs, setInputs] = React.useState<InputsModel>({
    beginningBalance: 0,
    totalDeposits: 0,
    totalWithdrawals: 0,
  });

  // NEW: show the “Use previous ending as beginning” button only when previous month exists with data
  const hasPrev = React.useMemo(() => {
    const { year: py, month: pm } = prevMonth(stmtYear, stmtMonth);
    const prev = readIndex()[makeId(py, pm)];
    return !!(
      prev &&
      ((prev.cachedTx?.length ?? 0) > 0 || (prev.pagesRaw?.length ?? 0) > 0)
    );
  }, [stmtYear, stmtMonth]);

  // Persistent rules + per-session overrides
  const [polarityRules, setPolarityRules] = React.useState<PolarityRule[]>([]);
  const [polarityOverrides, setPolarityOverrides] = React.useState<
    Record<string, "deposit" | "withdrawal">
  >({});

  // Step 1/2 file upload (PDF / CSV)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadBusy, setUploadBusy] = React.useState(false);
  const [uploadErr, setUploadErr] = React.useState<string | null>(null);
  const [dragActive, setDragActive] = React.useState(false);
  const [csvRows, setCsvRows] = React.useState<ParsedStatementTransaction[]>(
    []
  );
  const [uploadInfo, setUploadInfo] = React.useState<{
    fileName: string;
    kind: "pdf" | "csv";
    count: number;
    txCount: number;
    parserMode?: "columns" | "lines" | "none";
    exactMatch?: boolean;
    autoFilled: string[];
  } | null>(null);

  // Step 2
  const [pages, setPages] = React.useState<string[]>([]);
  const [currentDraft, setCurrentDraft] = React.useState<string>("");
  const [editingIndex, setEditingIndex] = React.useState<number | null>(null);

  // Step 3
  const [busy, setBusy] = React.useState(false);
  const [txs, setTxs] = React.useState<
    import("@/app/providers/ReconcilerProvider").Transaction[]
  >([]);
  const [parseErr, setParseErr] = React.useState<string | null>(null);

  // Cards on statement
  const uniqueCards = React.useMemo(() => {
    const s = new Set<string>();
    for (const t of txs) {
      const l4 = last4OrNull(t.cardLast4);
      if (l4) s.add(l4);
    }
    return Array.from(s);
  }, [txs]);

  const [cardLabelDrafts, setCardLabelDrafts] = React.useState<
    Record<string, string>
  >({});

  // Seed Step 4 drafts from saved spenderMap whenever cards or saved map change
  React.useEffect(() => {
    if (!uniqueCards.length) return;
    setCardLabelDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const l4 of uniqueCards) {
        const key = canon(l4);
        if (next[key] === undefined) {
          next[key] = spenderMap[key] || "";
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [uniqueCards, spenderMap]);

  const quickSpenderSuggestions = React.useMemo(() => {
    const set = new Set<string>();
    for (const v of Object.values(spenderMap || {})) {
      const trimmed = (v || "").trim();
      if (trimmed) set.add(trimmed);
    }
    set.add("Joint");
    return Array.from(set);
  }, [spenderMap]);

  const needsUserConfirmation = uniqueCards.length > 0;

  // Reset on open + load rules
  React.useEffect(() => {
    if (!open) return;
    setStep(1);
    setPages([]);
    setCsvRows([]);
    setUploadInfo(null);
    setUploadErr(null);
    setUploadBusy(false);
    setDragActive(false);
    setCurrentDraft("");
    setEditingIndex(null);
    setTxs([]);
    setCardLabelDrafts({});
    setParseErr(null);
    setPolarityOverrides({});
    try {
      setPolarityRules(readPolarityRules(scopedKey));
    } catch {
      setPolarityRules([]);
    }
  }, [open, scopedKey]);

  /* ---------- derived ---------- */

  // Step 1: Ending balance should be calculated from *user inputs*
  const step1Ending = React.useMemo(
    () =>
      +(
        (inputs.beginningBalance || 0) +
        (inputs.totalDeposits || 0) -
        (inputs.totalWithdrawals || 0)
      ).toFixed(2),
    [inputs]
  );

  // Step 3: derived from parsed txs (used in the Parse step tiles)
  const deposits = React.useMemo(
    () => txs.filter((t) => (t.amount ?? 0) > 0),
    [txs]
  );
  const withdrawals = React.useMemo(
    () => txs.filter((t) => (t.amount ?? 0) < 0),
    [txs]
  );

  const parsedDeposits = +deposits
    .reduce((s, r) => s + (r.amount ?? 0), 0)
    .toFixed(2);
  const parsedWithdrawals = +withdrawals
    .reduce((s, r) => s + Math.abs(r.amount ?? 0), 0)
    .toFixed(2);
  const endingBalance = +(
    (inputs.beginningBalance ?? 0) +
    parsedDeposits -
    parsedWithdrawals
  ).toFixed(2);

  const cleanZero = (n: number) => (Math.abs(n) < 0.005 ? 0 : n);
  const depDelta = cleanZero(
    +(parsedDeposits - (inputs.totalDeposits ?? 0)).toFixed(2)
  );
  const wdrDelta = cleanZero(
    +(parsedWithdrawals - (inputs.totalWithdrawals ?? 0)).toFixed(2)
  );
  const endDelta = cleanZero(
    +(
      endingBalance -
      ((inputs.beginningBalance ?? 0) +
        (inputs.totalDeposits ?? 0) -
        (inputs.totalWithdrawals ?? 0))
    ).toFixed(2)
  );

  const allGreen =
    depDelta === 0 &&
    wdrDelta === 0 &&
    endDelta === 0 &&
    txs.length > 0 &&
    !parseErr;

  // learn dominant signs from past statements
  const learned = React.useMemo(() => {
    const idx = readIndex();
    const pastTx: Array<{ description?: string; amount?: number }> = [];
    const ids = Object.keys(idx).sort().slice(-12);
    for (const id of ids) {
      const snap = idx[id];
      const rows = Array.isArray(snap?.cachedTx) ? snap.cachedTx : [];
      pastTx.push(...rows);
    }
    return learnDominantSigns(pastTx);
  }, []);

  const suspect = React.useMemo(() => {
    return txs
      .map((t, i) => {
        const reason1 = suspectPolarity(t);
        const sig = sigFromDesc(t.description || "");
        let reason2: string | null = null;
        if (sig) {
          const hist = learned.get(sig);
          if (hist && (hist.pos >= 3 || hist.neg >= 3)) {
            const dominant = hist.pos >= hist.neg ? "pos" : "neg";
            const nowIsPos = (t.amount ?? 0) >= 0;
            if (
              (dominant === "pos" && !nowIsPos) ||
              (dominant === "neg" && nowIsPos)
            ) {
              reason2 = `Sign deviates from history (${hist.pos}× + / ${hist.neg}× −)`;
            }
          }
        }
        const reason = reason1 || reason2;
        return reason ? { ...t, _idx: i, _reason: reason } : null;
      })
      .filter(Boolean) as any[];
  }, [txs, learned]);

  const deltaAbs = Math.abs(depDelta);
  const suspectSorted = React.useMemo(() => {
    return suspect.slice().sort((a: any, b: any) => {
      const da = Math.abs(Math.abs(a.amount ?? 0) - deltaAbs);
      const db = Math.abs(Math.abs(b.amount ?? 0) - deltaAbs);
      return da - db;
    });
  }, [suspect, depDelta]);

  // Delta helper: surface rows matching an extra deposit/withdrawal delta or duplicate (date+amount) rows
  const deltaCandidates = React.useMemo(() => {
    const out: Array<{ idx: number; tx: (typeof txs)[number]; tag: string }> =
      [];
    const seenIdx = new Set<number>();

    const checkDelta = (delta: number, wantPositive: boolean) => {
      if (delta <= 0.01) return;
      txs.forEach((t, idx) => {
        const amt = t.amount ?? 0;
        const rightSign = wantPositive ? amt > 0 : amt < 0;
        if (!rightSign) return;
        if (Math.abs(Math.abs(amt) - delta) <= 0.01 && !seenIdx.has(idx)) {
          seenIdx.add(idx);
          out.push({
            idx,
            tx: t,
            tag: `Matches ${wantPositive ? "deposit" : "withdrawal"} delta (${money(delta)})`,
          });
        }
      });
    };

    checkDelta(wdrDelta, false);
    checkDelta(depDelta, true);

    // Also flag exact duplicate (date + amount) rows when parsed total is over
    if (wdrDelta > 0.01 || depDelta > 0.01) {
      const groups = new Map<string, number[]>();
      txs.forEach((t, idx) => {
        const amt = t.amount ?? 0;
        if ((wdrDelta > 0.01 && amt < 0) || (depDelta > 0.01 && amt > 0)) {
          const k = `${t.date}|${amt.toFixed(2)}`;
          const arr = groups.get(k) ?? [];
          arr.push(idx);
          groups.set(k, arr);
        }
      });
      for (const indices of groups.values()) {
        if (indices.length >= 2) {
          for (const idx of indices) {
            if (!seenIdx.has(idx)) {
              seenIdx.add(idx);
              out.push({
                idx,
                tx: txs[idx],
                tag: "Possible duplicate (same date & amount)",
              });
            }
          }
        }
      }
    }

    return out.slice(0, 12);
  }, [txs, depDelta, wdrDelta]);

  function removeParsedRow(idx: number) {
    setTxs((rows) => rows.filter((_, i) => i !== idx));
  }

  /* ---------- actions ---------- */

  function useParsedTotals() {
    setInputs((prev) => ({
      ...prev,
      totalDeposits: parsedDeposits,
      totalWithdrawals: parsedWithdrawals,
    }));
  }

  function seedBeginningFromPrev() {
    const { year: py, month: pm } = prevMonth(stmtYear, stmtMonth);
    const prevId = makeId(py, pm);
    const idx = readIndex();
    const prev = idx[prevId];
    if (!prev) return;
    const prevRows = Array.isArray(prev.cachedTx) ? prev.cachedTx : [];
    const prevBegin = prev.inputs?.beginningBalance ?? 0;
    const prevDeposits = +prevRows
      .reduce((s, r: any) => s + (r.amount > 0 ? r.amount : 0), 0)
      .toFixed(2);
    const prevWithdrawals = +prevRows
      .reduce((s, r: any) => s + (r.amount < 0 ? Math.abs(r.amount) : 0), 0)
      .toFixed(2);
    const prevEnd = +(prevBegin + prevDeposits - prevWithdrawals).toFixed(2);
    setInputs((prevX) => ({ ...prevX, beginningBalance: prevEnd }));
  }

  function addOrSavePage() {
    const cleaned = normalizePageText(currentDraft || "");
    if (!cleaned.trim()) return;
    setCsvRows([]);
    setPages((ps) =>
      editingIndex === null
        ? [...ps, cleaned]
        : Object.assign(ps.slice(), { [editingIndex]: cleaned })
    );
    setCurrentDraft("");
    setEditingIndex(null);
  }

  function startEdit(i: number) {
    setEditingIndex(i);
    setCurrentDraft(pages[i] || "");
  }

  function removePage(i: number) {
    setCsvRows([]);
    setPages((ps) => ps.filter((_, idx) => idx !== i));
    if (editingIndex === i) {
      setEditingIndex(null);
      setCurrentDraft("");
    } else if (editingIndex !== null && i < editingIndex) {
      setEditingIndex(editingIndex - 1);
    }
  }

  function clearAllPages() {
    setCsvRows([]);
    setPages([]);
    setCurrentDraft("");
    setEditingIndex(null);
  }

  async function handleUploadFile(file: File | null | undefined) {
    if (!file) return;
    setUploadBusy(true);
    setUploadErr(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/import/parse-statement", {
        method: "POST",
        body: form,
      });
      const json = (await res.json()) as
        | ({ ok: true; fileName: string } & ParsedStatementResponse)
        | { error?: string };

      if (!res.ok || !("ok" in json) || !json.ok) {
        const msg =
          "error" in json && json.error
            ? json.error
            : "Could not parse the uploaded file.";
        throw new Error(msg);
      }

      const filled: string[] = [];
      const d = json.detected;
      if (d.stmtYear) {
        setStmtYear(d.stmtYear);
        filled.push(`Year (${d.stmtYear})`);
      }
      if (d.stmtMonth) {
        setStmtMonth(d.stmtMonth);
        filled.push(`Month (${monthLabel(d.stmtMonth)})`);
      }
      if (d.beginningBalance !== null) filled.push("Beginning balance");
      if (d.totalDeposits !== null) filled.push("Deposits");
      if (d.totalWithdrawals !== null) filled.push("Withdrawals");
      setInputs((prev) => ({
        ...prev,
        beginningBalance:
          d.beginningBalance !== null
            ? d.beginningBalance
            : prev.beginningBalance,
        totalDeposits:
          d.totalDeposits !== null ? d.totalDeposits : prev.totalDeposits,
        totalWithdrawals:
          d.totalWithdrawals !== null
            ? d.totalWithdrawals
            : prev.totalWithdrawals,
      }));

      if (json.kind === "pdf") {
        const normalized = json.pages.map((p) => normalizePageText(p));
        setPages(normalized);
        setCsvRows(json.transactions ?? []);
        setCurrentDraft("");
        setEditingIndex(null);
        setUploadInfo({
          fileName: json.fileName,
          kind: "pdf",
          count: normalized.length,
          txCount: json.transactions?.length ?? 0,
          parserMode: json.parserMode,
          exactMatch: json.reconciliation?.exactMatch,
          autoFilled: filled,
        });
      } else {
        setCsvRows(json.transactions);
        setPages([]);
        setCurrentDraft("");
        setEditingIndex(null);
        setUploadInfo({
          fileName: json.fileName,
          kind: "csv",
          count: json.transactions.length,
          txCount: json.transactions.length,
          autoFilled: filled,
        });
      }
    } catch (e: unknown) {
      setUploadErr(
        e instanceof Error ? e.message : "Failed to upload statement file."
      );
    } finally {
      setUploadBusy(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function runParsing(
    explicitPages?: string[],
    explicitCsvRows?: ParsedStatementTransaction[]
  ) {
    setBusy(true);
    setParseErr(null);
    await new Promise((r) => setTimeout(r, 0));

    try {
      const activeCsv = explicitCsvRows ?? csvRows;
      const basePages = explicitPages ?? pages;
      if (!activeCsv.length && !basePages.length) {
        setParseErr("Upload a PDF/CSV statement or paste at least one page.");
        return;
      }

      // Track which rows have column-verified polarity from the PDF table
      const columnLockedIds = new Set<string>();
      const rawRows: TxRow[] = activeCsv.length
        ? activeCsv.map((r) => {
            if (r.polaritySource === "column") {
              columnLockedIds.add(r.id);
            }
            return {
              id: r.id,
              date: r.date,
              description: r.description,
              amount: r.amount,
              cardLast4: r.cardLast4,
              user: r.user,
              raw: r.raw,
            };
          })
        : rebuildFromPages(
            basePages.map((p) => normalizePageText(p)),
            stmtYear,
            applyAlias
          ).txs;

      backfillCategoryRulesFromStatements(
        Object.values(readIndex()),
        applyAlias
      );
      const rules = readCatRules();
      const overrides = readOverrides();
      const withOverrides = rawRows.map((r) => {
        const existingOv = (r.categoryOverride ?? "").trim();
        if (existingOv && existingOv.toLowerCase() !== "uncategorized")
          return r;
        const k = keyForTx(r.date || "", r.description || "", r.amount ?? 0);
        const ov = (overrides[k] ?? "").trim();
        return ov && ov.toLowerCase() !== "uncategorized"
          ? { ...r, categoryOverride: ov }
          : r;
      });
      const withRules = applyCategoryRulesTo(rules, withOverrides, applyAlias);

      const cleaned = withRules.map((t) => ({
        ...t,
        category: normalizeToCanonical(t.category, {
          isDemo: false,
          description: t.description,
          merchant: (t as any).merchant || undefined,
          mcc: (t as any).mcc || undefined,
        }),
        // normalize last-4 to digits or undefined
        cardLast4: last4OrNull(t.cardLast4) ?? undefined,
      }));

      // 1) Apply PERSISTENT polarity rules only to heuristic rows (never override column-verified PDF amounts)
      let rows = cleaned;
      try {
        const beforeSigns = cleaned.map((t) => ((t.amount ?? 0) >= 0 ? 1 : -1));
        const applied = applyPolarityRulesTo(polarityRules, cleaned).map(
          (row, idx) =>
            row.id && columnLockedIds.has(row.id) ? cleaned[idx] : row
        );
        const afterSigns = applied.map((t) => ((t.amount ?? 0) >= 0 ? 1 : -1));

        const flips = beforeSigns.reduce(
          (n, s, i) => n + (s !== afterSigns[i] ? 1 : 0),
          0
        );
        const tooManyFlips =
          flips > Math.max(10, Math.floor(cleaned.length * 0.5));
        rows = tooManyFlips ? cleaned : applied;
      } catch {
        // if anything goes sideways, keep cleaned rows
        rows = cleaned;
      }

      // 2) Apply per-row session overrides (explicit user actions only)
      rows = rows.map((t) => {
        const key = t.id ?? `${t.date}|${t.amount}|${t.description}`;
        const ov = polarityOverrides[key];
        if (!ov) return t;
        const amt = t.amount ?? 0;
        if (ov === "deposit" && amt < 0) return { ...t, amount: Math.abs(amt) };
        if (ov === "withdrawal" && amt > 0)
          return { ...t, amount: -Math.abs(amt) };
        return t;
      });

      setTxs(rows);
    } catch (e: any) {
      setParseErr(e?.message || "Failed to parse pages.");
    } finally {
      setBusy(false);
    }
  }

  function commitDraftIfNeeded(): string[] {
    const draft = currentDraft.trim();
    if (!draft) return pages;
    const cleaned = normalizePageText(draft);
    const next = [...pages, cleaned];
    setCsvRows([]);
    setPages(next);
    setCurrentDraft("");
    setEditingIndex(null);
    return next;
  }

  function saveStatement() {
    // Persist any card-last-4 label edits made in Step 4 to household spenders
    const resolvedSpenderMap: Record<string, string> = { ...spenderMap };
    for (const l4 of uniqueCards) {
      const key = canon(l4);
      const draftVal = (cardLabelDrafts[key] ?? "").trim();
      if (draftVal) {
        resolvedSpenderMap[key] = draftVal;
        if (spenderMap[key] !== draftVal) {
          setSpender(key, draftVal);
        }
      }
    }

    const id = makeId(stmtYear, stmtMonth);
    const label = `${monthLabel(stmtMonth)} ${stmtYear}`;
    const existing = readIndex()[id];

    const base: StatementSnapshot =
      existing ?? emptyStatement(id, label, stmtYear, stmtMonth);

    const snap: StatementSnapshot = {
      ...base,
      stmtYear,
      stmtMonth,
      label,
      pagesRaw: pages,
      inputs: {
        beginningBalance: inputs.beginningBalance ?? 0,
        totalDeposits: inputs.totalDeposits ?? 0,
        totalWithdrawals: inputs.totalWithdrawals ?? 0,
      },
      cachedTx: txs.map((t) => {
        const l4 = last4OrNull(t.cardLast4) ?? undefined;
        const mappedUser = l4 ? resolvedSpenderMap[canon(l4)] : undefined;
        return {
          ...t,
          cardLast4: l4,
          user: mappedUser || t.user,
        };
      }),
      normalizerVersion: NORMALIZER_VERSION,
    };

    upsertStatement(snap);
    writeCurrentId(id);
    try {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "forevian.currentStatementId",
          newValue: id,
        })
      );
    } catch {}
    onClose();
    onDone?.(id);
  }

  // Row-level actions
  function flipRowPolarity(idx: number) {
    setTxs((rows) => {
      const next = rows.slice();
      next[idx] = {
        ...next[idx],
        amount: flipAmountSign(next[idx].amount ?? 0),
      };
      return next;
    });
  }

  function overrideRowPolarity(idx: number, as: "deposit" | "withdrawal") {
    setTxs((rows) => {
      const next = rows.slice();
      const t = next[idx];
      const amt = t.amount ?? 0;
      next[idx] = {
        ...t,
        amount: as === "deposit" ? Math.abs(amt) : -Math.abs(amt),
      };
      const key = t.id ?? `${t.date}|${t.amount}|${t.description}`;
      setPolarityOverrides((m) => ({ ...m, [key]: as }));
      return next;
    });
  }

  function createPolarityRuleFromRow(
    idx: number,
    as: "deposit" | "withdrawal"
  ) {
    const t = txs[idx];
    const patt = makePatternFromDesc(t.description || "");
    const nextRules = upsertPolarityRule({ pattern: patt, as }, scopedKey);
    setPolarityRules(nextRules);
  }

  function removeRule(i: number) {
    const next = removePolarityRule(i, scopedKey);
    setPolarityRules(next);
  }

  if (!open) return null;

  const headerSteps = needsUserConfirmation
    ? [
        { n: 1 as const, label: "Upload & Info" },
        { n: 2 as const, label: "Pages" },
        { n: 3 as const, label: "Parse & Verify" },
        { n: 4 as const, label: "Users" },
      ]
    : [
        { n: 1 as const, label: "Upload & Info" },
        { n: 2 as const, label: "Pages" },
        { n: 3 as const, label: "Parse & Verify" },
      ];

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center"
      aria-modal="true"
      role="dialog"
    >
      {/* backdrop */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden
      />
      {/* panel */}
      <div className="relative w-[min(980px,96vw)] max-h-[94vh] overflow-auto rounded-2xl border border-slate-700 bg-slate-950 p-4 shadow-xl">
        {/* header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            {headerSteps.map((s) => (
              <div key={s.n} className="flex items-center gap-2">
                <div
                  className={[
                    "w-6 h-6 rounded-full grid place-items-center border",
                    step === s.n
                      ? "bg-cyan-500 text-slate-900 border-cyan-400"
                      : step > s.n
                        ? "bg-emerald-500 text-white border-emerald-400"
                        : "bg-slate-800 border-slate-700 text-slate-300",
                  ].join(" ")}
                >
                  {s.n}
                </div>
                <div
                  className={step === s.n ? "font-semibold" : "text-slate-300"}
                >
                  {s.label}
                </div>
                {s.n !== headerSteps[headerSteps.length - 1].n && (
                  <div className="w-8 h-px bg-slate-700" />
                )}
              </div>
            ))}
          </div>
          <button
            onClick={onClose}
            className="text-sm rounded-xl border border-slate-700 px-3 py-1 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        {/* hidden shared file input for Step 1 & Step 2 */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.csv,application/pdf,text/csv"
          className="hidden"
          onChange={(e) => handleUploadFile(e.target.files?.[0])}
        />

        {/* step 1 */}
        {step === 1 && (
          <Panel className="p-4 mt-4 space-y-4">
            <h3 className="font-semibold">
              1) Upload statement (PDF / CSV) or enter summary info
            </h3>

            {/* One-step PDF / CSV dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleUploadFile(e.dataTransfer.files?.[0]);
              }}
              className={[
                "rounded-2xl border-2 border-dashed p-4 transition-colors",
                dragActive
                  ? "border-cyan-400 bg-cyan-950/30"
                  : "border-cyan-500/40 bg-slate-950/60 hover:border-cyan-400/70",
              ].join(" ")}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl border border-cyan-500/40 bg-cyan-500/10 grid place-items-center shrink-0">
                    {uploadBusy ? (
                      <Loader2 className="h-5 w-5 text-cyan-300 animate-spin" />
                    ) : (
                      <FileUp className="h-5 w-5 text-cyan-300" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {uploadBusy
                        ? "Extracting statement pages & totals…"
                        : "Upload your monthly bank statement (.pdf or .csv)"}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Drag &amp; drop a file here or pick one from your phone or
                      computer. Automatically extracts every page and fills in
                      month, year, and summary balances.
                    </p>
                  </div>
                </div>
                <ToolbarButton
                  variant="primary"
                  disabled={uploadBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="shrink-0 w-full sm:w-auto text-center"
                >
                  {uploadBusy ? "Reading…" : "Choose PDF / CSV"}
                </ToolbarButton>
              </div>

              {uploadErr && (
                <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                  {uploadErr}
                </div>
              )}

              {uploadInfo && !uploadBusy && (
                <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-start gap-2 text-emerald-100">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-medium">
                        {uploadInfo.kind === "pdf" ? (
                          <>
                            Loaded {uploadInfo.count}{" "}
                            {`page${uploadInfo.count === 1 ? "" : "s"}`}
                            {uploadInfo.txCount > 0
                              ? ` · ${uploadInfo.txCount} transaction${
                                  uploadInfo.txCount === 1 ? "" : "s"
                                } parsed`
                              : ""}{" "}
                            from{" "}
                            <span className="font-mono">
                              {uploadInfo.fileName}
                            </span>
                          </>
                        ) : (
                          <>
                            Loaded {uploadInfo.count}{" "}
                            {`transaction${uploadInfo.count === 1 ? "" : "s"}`}{" "}
                            from{" "}
                            <span className="font-mono">
                              {uploadInfo.fileName}
                            </span>
                          </>
                        )}
                      </div>
                      {uploadInfo.exactMatch && (
                        <div className="text-cyan-300 mt-0.5">
                          Exact match with statement deposits &amp; withdrawals
                          totals
                        </div>
                      )}
                      {uploadInfo.autoFilled.length > 0 && (
                        <div className="text-emerald-300/90 mt-0.5">
                          Auto-filled: {uploadInfo.autoFilled.join(" · ")}
                        </div>
                      )}
                    </div>
                  </div>
                  <ToolbarButton
                    variant="primary"
                    onClick={() => {
                      setStep(3);
                      setTimeout(() => runParsing(pages, csvRows), 0);
                    }}
                    className="shrink-0"
                  >
                    Review &amp; Reconcile →
                  </ToolbarButton>
                </div>
              )}
            </div>

            <div className="grid md:grid-cols-4 gap-3 items-end">
              {/* Year */}
              <div>
                <label className="text-xs block mb-1 text-slate-400">
                  Statement Year
                </label>
                <input
                  type="number"
                  className="w-full rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 px-3 py-2"
                  value={stmtYear}
                  onChange={(e) =>
                    setStmtYear(Number(e.target.value) || stmtYear)
                  }
                />
              </div>

              {/* Month */}
              <div>
                <label className="text-xs block mb-1 text-slate-400">
                  Statement Month
                </label>
                <select
                  className="w-full rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 px-3 py-2"
                  value={stmtMonth}
                  onChange={(e) => setStmtMonth(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Beginning */}
              <div>
                <label className="text-xs block mb-1 text-slate-400">
                  Beginning Balance
                </label>
                <input
                  type="number"
                  step="0.01"
                  className="w-full rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 px-3 py-2"
                  value={inputs.beginningBalance}
                  onChange={(e) =>
                    setInputs((x) => ({
                      ...x,
                      beginningBalance: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>

              {/* helper */}
              <div className="flex flex-wrap gap-2">
                {hasPrev && (
                  <ToolbarButton
                    onClick={seedBeginningFromPrev}
                    className="w-full sm:w-auto"
                  >
                    Use previous ending as beginning
                  </ToolbarButton>
                )}
              </div>

              {/* Deposits */}
              <div>
                <label className="text-xs block mb-1 text-slate-400">
                  Total Deposits
                </label>
                <input
                  type="number"
                  step="0.01"
                  className="w-full rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 px-3 py-2"
                  value={inputs.totalDeposits}
                  onChange={(e) =>
                    setInputs((x) => ({
                      ...x,
                      totalDeposits: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>

              {/* Withdrawals */}
              <div>
                <label className="text-xs block mb-1 text-slate-400">
                  Total Withdrawals
                </label>
                <input
                  type="number"
                  step="0.01"
                  className="w-full rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 px-3 py-2"
                  value={inputs.totalWithdrawals}
                  onChange={(e) =>
                    setInputs((x) => ({
                      ...x,
                      totalWithdrawals: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>

              {/* Ending Balance (calculated from USER INPUTS) */}
              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-3">
                <div className="text-xs text-slate-400">
                  Ending Balance (calculated)
                </div>
                <div className="text-lg font-semibold text-cyan-300 mt-0.5">
                  {money(step1Ending)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  beginning + deposits − withdrawals
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {uploadInfo && (
                <ToolbarButton
                  variant="primary"
                  onClick={() => {
                    setStep(3);
                    setTimeout(() => runParsing(pages, csvRows), 0);
                  }}
                >
                  Review &amp; Reconcile →
                </ToolbarButton>
              )}
              <ToolbarButton onClick={() => setStep(2)} variant="default">
                {uploadInfo ? "Inspect Pages →" : "Or Paste Pages Manually →"}
              </ToolbarButton>
            </div>
          </Panel>
        )}

        {/* step 2 — uploaded pages or manual paste fallback */}
        {step === 2 && (
          <Panel className="p-4 mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">
                2) Statement pages (upload or paste manually)
              </h3>
              <ToolbarButton
                disabled={uploadBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5"
              >
                <FileText className="h-4 w-4 text-cyan-300" />
                {uploadBusy ? "Reading…" : "Upload PDF / CSV"}
              </ToolbarButton>
            </div>
            {csvRows.length > 0 && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
                {uploadInfo?.kind === "pdf"
                  ? `PDF parsed with ${csvRows.length} column-verified transactions ready for Step 3 (editing pages below switches to text-paste parsing).`
                  : `CSV loaded with ${csvRows.length} structured transactions ready for Step 3.`}
              </div>
            )}

            <p className="text-sm text-slate-300">
              Paste <strong>one page at a time</strong>, then click{" "}
              <em>{editingIndex === null ? "Add page" : "Save changes"}</em>.
            </p>

            <textarea
              rows={12}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 placeholder-slate-500"
              placeholder={`Paste a single statement page here…`}
              value={currentDraft}
              onChange={(e) => setCurrentDraft(e.target.value)}
            />

            <div className="flex flex-wrap gap-2">
              <ToolbarButton
                onClick={addOrSavePage}
                disabled={!currentDraft.trim()}
                variant="primary"
                className="w-full sm:w-auto"
              >
                {editingIndex === null ? "Add page" : "Save changes"}
              </ToolbarButton>
              {editingIndex !== null && (
                <ToolbarButton
                  onClick={() => {
                    setEditingIndex(null);
                    setCurrentDraft("");
                  }}
                  className="w-full sm:w-auto"
                >
                  Cancel edit
                </ToolbarButton>
              )}
              {pages.length > 0 && (
                <ToolbarButton
                  onClick={clearAllPages}
                  variant="danger"
                  className="w-full sm:w-auto"
                >
                  Clear all pages
                </ToolbarButton>
              )}
            </div>

            {pages.length > 0 ? (
              <div className="text-xs text-slate-400">
                <div className="opacity-80 mb-1">
                  Pages ready: {pages.length}
                </div>
                <ul className="flex flex-wrap gap-2">
                  {pages.map((p, i) => {
                    const lines = p.split(/\r?\n/).filter(Boolean).length;
                    return (
                      <li
                        key={i}
                        className="flex items-center gap-2 rounded-lg border border-slate-700 px-2 py-1"
                      >
                        <span>Page {i + 1}</span>
                        <span className="opacity-60">({lines} lines)</span>
                        <button
                          className="text-xs border border-slate-700 rounded-xl px-2 py-0.5 hover:bg-slate-800"
                          onClick={() => startEdit(i)}
                        >
                          Edit
                        </button>
                        <button
                          className="text-xs border border-slate-700 rounded-xl px-2 py-0.5 hover:bg-slate-800"
                          onClick={() => removePage(i)}
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="text-xs text-slate-400">No pages added yet.</div>
            )}

            <div className="flex justify-between">
              <ToolbarButton onClick={() => setStep(1)}>← Back</ToolbarButton>
              <ToolbarButton
                variant="primary"
                onClick={() => {
                  const next = commitDraftIfNeeded();
                  setStep(3);
                  setTimeout(() => runParsing(next, csvRows), 0);
                }}
                disabled={
                  csvRows.length === 0 &&
                  pages.length === 0 &&
                  !currentDraft.trim()
                }
              >
                Continue to Parse →
              </ToolbarButton>
            </div>
          </Panel>
        )}

        {/* step 3 */}
        {step === 3 && (
          <Panel className="p-4 mt-4 space-y-4">
            <h3 className="font-semibold">3) Parse & verify totals</h3>

            {parseErr && (
              <div className="text-sm text-rose-300">{parseErr}</div>
            )}

            {/* Status tiles */}
            <div className="grid md:grid-cols-3 gap-3 text-sm">
              <div
                className={`rounded-2xl border p-3 ${
                  depDelta === 0 ? "border-emerald-500" : "border-amber-500"
                }`}
              >
                <div className="text-xs text-slate-400">Parsed Deposits</div>
                <div
                  className={`text-lg font-semibold ${
                    depDelta === 0 ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {money(parsedDeposits)}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  User: {money(inputs.totalDeposits)} (Δ {money(depDelta)})
                </div>
              </div>

              <div
                className={`rounded-2xl border p-3 ${
                  wdrDelta === 0 ? "border-emerald-500" : "border-amber-500"
                }`}
              >
                <div className="text-xs text-slate-400">Parsed Withdrawals</div>
                <div
                  className={`text-lg font-semibold ${
                    wdrDelta === 0 ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {money(parsedWithdrawals)}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  User: {money(inputs.totalWithdrawals)} (Δ {money(wdrDelta)})
                </div>
              </div>

              <div
                className={`rounded-2xl border p-3 ${
                  endDelta === 0 ? "border-emerald-500" : "border-rose-500"
                }`}
              >
                <div className="text-xs text-slate-400">Ending Balance</div>
                <div
                  className={`text-lg font-semibold ${
                    endDelta === 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {money(endingBalance)}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  User:{" "}
                  {money(
                    (inputs.beginningBalance ?? 0) +
                      (inputs.totalDeposits ?? 0) -
                      (inputs.totalWithdrawals ?? 0)
                  )}{" "}
                  (Δ {money(endDelta)})
                </div>
              </div>
            </div>

            {/* Assistance */}
            {!(depDelta === 0 && wdrDelta === 0) && (
              <div className="rounded-xl border border-amber-500/60 bg-amber-500/10 p-3 text-sm">
                <div className="font-medium text-amber-300 mb-1">
                  Something’s off
                </div>
                <ul className="list-disc pl-5 space-y-1 text-amber-200/90">
                  <li>Verify that all statement pages were added.</li>
                  <li>
                    Check if any amounts are negative/positive where they
                    shouldn’t be.
                  </li>
                  <li>
                    If your bank shows credits in parentheses, ensure they’re
                    captured correctly.
                  </li>
                  <li>
                    Try “Use parsed totals” if your entered totals were manual.
                  </li>
                </ul>
              </div>
            )}

            {/* Delta Match / Duplicate Inspector */}
            {!(depDelta === 0 && wdrDelta === 0) &&
              deltaCandidates.length > 0 && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3 text-sm space-y-2">
                  <div className="font-medium text-rose-200">
                    Rows likely causing the difference
                  </div>
                  <div className="divide-y divide-slate-800">
                    {deltaCandidates.map(({ idx, tx, tag }) => (
                      <div
                        key={tx.id ?? idx}
                        className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-100 font-medium truncate">
                            {tx.date} · {tx.description}
                          </div>
                          <div className="text-rose-300/90 mt-0.5">
                            {money(Math.abs(tx.amount ?? 0))} (
                            {(tx.amount ?? 0) >= 0 ? "Deposit" : "Withdrawal"})
                            · {tag}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <ToolbarButton
                            onClick={() => flipRowPolarity(idx)}
                            className="px-2.5 py-1 text-xs"
                          >
                            Flip sign
                          </ToolbarButton>
                          <ToolbarButton
                            variant="danger"
                            onClick={() => removeParsedRow(idx)}
                            className="px-2.5 py-1 text-xs"
                          >
                            Remove row
                          </ToolbarButton>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {suspectSorted.length > 0 && (
              <div className="rounded-2xl border border-cyan-600/60 bg-cyan-600/10 p-3 mt-2">
                <div className="text-sm font-semibold text-cyan-200 mb-2">
                  Polarity Troubleshooter
                </div>
                <div className="text-xs text-slate-300 mb-3">
                  We found transactions whose description suggests a different
                  sign than the parsed amount. Flip individual rows, or create a
                  rule so similar lines are auto-fixed on re-parse.
                </div>
                <div className="rounded-xl border border-slate-700 overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-800/60">
                      <tr>
                        <th className="text-left p-2 w-[88px]">Date</th>
                        <th className="text-left p-2">Description</th>
                        <th className="text-right p-2 w-[120px]">Amount</th>
                        <th className="text-left p-2 w-[120px]">Interpreted</th>
                        <th className="text-left p-2">Reason</th>
                        <th className="text-left p-2 w-[320px]">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {suspectSorted.map((t: any) => {
                        const isDeposit = (t.amount ?? 0) > 0;
                        return (
                          <tr
                            key={`${t._idx}-${t.amount}-${t.description}`}
                            className="border-t border-slate-800 align-top"
                          >
                            <td className="p-2 text-slate-300">{t.date}</td>
                            <td className="p-2">
                              <div className="text-slate-100">
                                {t.description}
                              </div>
                            </td>
                            <td className="p-2 text-right font-mono">
                              {money(Math.abs(t.amount ?? 0))}
                            </td>
                            <td className="p-2">
                              <span
                                className={`inline-block rounded-md px-2 py-0.5 text-xs border ${
                                  isDeposit
                                    ? "text-emerald-300 border-emerald-500/70 bg-emerald-500/10"
                                    : "text-rose-300 border-rose-500/70 bg-rose-500/10"
                                }`}
                              >
                                {isDeposit ? "Deposit" : "Withdrawal"}
                              </span>
                            </td>
                            <td className="p-2 text-xs text-amber-300">
                              {t._reason}
                            </td>
                            <td className="p-2">
                              <div className="flex flex-wrap gap-2">
                                <ToolbarButton
                                  onClick={() => flipRowPolarity(t._idx!)}
                                >
                                  Flip sign
                                </ToolbarButton>
                                <ToolbarButton
                                  onClick={() =>
                                    overrideRowPolarity(t._idx!, "deposit")
                                  }
                                >
                                  Set as Deposit
                                </ToolbarButton>
                                <ToolbarButton
                                  onClick={() =>
                                    overrideRowPolarity(t._idx!, "withdrawal")
                                  }
                                >
                                  Set as Withdrawal
                                </ToolbarButton>
                                <ToolbarButton
                                  onClick={() =>
                                    createPolarityRuleFromRow(
                                      t._idx!,
                                      "deposit"
                                    )
                                  }
                                  className="sm:w-auto"
                                >
                                  Always Deposit (rule)
                                </ToolbarButton>
                                <ToolbarButton
                                  onClick={() =>
                                    createPolarityRuleFromRow(
                                      t._idx!,
                                      "withdrawal"
                                    )
                                  }
                                  className="sm:w-auto"
                                >
                                  Always Withdrawal (rule)
                                </ToolbarButton>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {polarityRules.length > 0 && (
                  <div className="mt-3 text-xs text-slate-300">
                    <div className="font-semibold mb-1">
                      Active polarity rules
                    </div>
                    <ul className="list-disc pl-5 space-y-1">
                      {polarityRules.map((r, i) => (
                        <li key={i}>
                          <code className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700">{`/${r.pattern}/i`}</code>{" "}
                          → <span className="text-cyan-300">{r.as}</span>
                          <button
                            className="ml-2 text-rose-300 hover:underline"
                            onClick={() => removeRule(i)}
                          >
                            remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between">
              <ToolbarButton onClick={() => setStep(2)}>← Back</ToolbarButton>
              <div className="flex gap-2">
                <ToolbarButton onClick={() => runParsing()} disabled={busy}>
                  {busy ? "Parsing…" : "Re-run parsing"}
                </ToolbarButton>
                <ToolbarButton onClick={useParsedTotals}>
                  Use parsed totals
                </ToolbarButton>
                <ToolbarButton
                  variant="primary"
                  onClick={() => {
                    if (needsUserConfirmation) setStep(4);
                    else saveStatement();
                  }}
                  disabled={!allGreen}
                >
                  {needsUserConfirmation ? "Continue →" : "Finish & Save"}
                </ToolbarButton>
              </div>
            </div>
          </Panel>
        )}

        {/* step 4 — editable card-to-user assignments */}
        {step === 4 && (
          <Panel className="p-4 mt-4 space-y-4">
            <h3 className="font-semibold">4) Users</h3>

            {!spendersReady ? (
              <div className="text-sm text-slate-300">
                Loading your user labels…
              </div>
            ) : singleUser ? (
              <div className="rounded-2xl border border-emerald-500/60 bg-emerald-500/10 p-3 text-sm text-emerald-200">
                Single-user mode is active. We won’t show a “User” column in the
                Reconciler.
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-300">
                  We detected these card last-4 values in this statement. Assign
                  or update any card label below — changes save automatically to
                  your Household cloud for future imports.
                </p>
                <div className="rounded-xl border border-slate-700 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-800/60">
                      <tr>
                        <th className="text-left p-2.5">Card</th>
                        <th className="text-left p-2.5">Assigned user</th>
                        <th className="text-left p-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uniqueCards.map((l4) => {
                        const key = canon(l4);
                        const val =
                          cardLabelDrafts[key] ?? spenderMap[key] ?? "";
                        const ok = val.trim().length > 0;
                        return (
                          <tr key={l4} className="border-t border-slate-800">
                            <td className="p-2.5 font-mono whitespace-nowrap">
                              •••• {l4}
                            </td>
                            <td className="p-2.5">
                              <div className="flex flex-col gap-1.5">
                                <input
                                  type="text"
                                  value={val}
                                  placeholder="e.g. Mike, Beth, Joint"
                                  onChange={(e) =>
                                    setCardLabelDrafts((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => {
                                    const trimmed = val.trim();
                                    if (
                                      trimmed &&
                                      spenderMap[key] !== trimmed
                                    ) {
                                      setSpender(key, trimmed);
                                    }
                                  }}
                                  className="w-full max-w-xs rounded-xl bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                                />
                                {quickSpenderSuggestions.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {quickSpenderSuggestions.map((sug) => (
                                      <button
                                        key={sug}
                                        type="button"
                                        onClick={() => {
                                          setCardLabelDrafts((prev) => ({
                                            ...prev,
                                            [key]: sug,
                                          }));
                                          setSpender(key, sug);
                                        }}
                                        className={`rounded-lg px-2 py-0.5 text-xs border transition-colors cursor-pointer ${
                                          val.trim().toLowerCase() ===
                                          sug.toLowerCase()
                                            ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                                            : "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                                        }`}
                                      >
                                        {sug}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="p-2.5 whitespace-nowrap">
                              {ok ? (
                                <span className="inline-block text-emerald-300 border border-emerald-500/70 bg-emerald-500/10 rounded-lg px-2 py-0.5 text-xs">
                                  ✓ Ready
                                </span>
                              ) : (
                                <span className="inline-block text-amber-300 border border-amber-500/70 bg-amber-500/10 rounded-lg px-2 py-0.5 text-xs">
                                  ! Needs label
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="text-xs text-slate-400">
                  Tip: You can also manage or remove old card numbers anytime
                  under <strong>Profile &amp; Household</strong>.
                </div>
              </>
            )}

            <div className="flex justify-between">
              <ToolbarButton onClick={() => setStep(3)}>← Back</ToolbarButton>
              <ToolbarButton variant="primary" onClick={saveStatement}>
                Finish &amp; Save
              </ToolbarButton>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
