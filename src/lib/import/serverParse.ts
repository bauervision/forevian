// src/lib/import/serverParse.ts
import { extractCardLast4, userFromLast4 } from "@/lib/txEnrich";

export type DetectedStatementMeta = {
  stmtYear: number | null;
  stmtMonth: number | null; // 1..12
  beginningBalance: number | null;
  totalDeposits: number | null;
  totalWithdrawals: number | null;
  endingBalance: number | null;
};

export type ParsedStatementTransaction = {
  id: string;
  date: string; // MM/DD
  description: string;
  amount: number; // + deposit, - withdrawal
  cardLast4?: string;
  user?: string;
  raw?: string;
  polaritySource?: "column" | "sign" | "section" | "heuristic";
  parseNotes?: string[];
};

/** @deprecated Alias kept for backward compatibility */
export type ParsedCsvTransaction = ParsedStatementTransaction;

export type PdfReconciliationSummary = {
  parsedDeposits: number;
  parsedWithdrawals: number;
  depositsDelta: number | null;
  withdrawalsDelta: number | null;
  exactMatch: boolean;
};

export type ParsedStatementResponse =
  | {
      kind: "pdf";
      pageCount: number;
      pages: string[];
      transactions: ParsedStatementTransaction[];
      parserMode: "columns" | "lines" | "none";
      reconciliation: PdfReconciliationSummary;
      detected: DetectedStatementMeta;
    }
  | {
      kind: "csv";
      rowCount: number;
      transactions: ParsedStatementTransaction[];
      detected: DetectedStatementMeta;
    };

const MONTH_NAMES: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function parseMoneyString(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const isParenNeg = /^\(.*\)$/.test(s);
  const hasLeadingMinus = /^[-−]/.test(s) || /\s[-−]\s*\$?/.test(s);
  const cleaned = s.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  const signed = isParenNeg || hasLeadingMinus ? -Math.abs(n) : n;
  return +signed.toFixed(2);
}

function parsePositiveMoney(raw: string | undefined | null): number | null {
  const n = parseMoneyString(raw);
  return n === null ? null : +Math.abs(n).toFixed(2);
}

export function extractStatementSummary(text: string): DetectedStatementMeta {
  const txt = String(text || "");

  // 1) Infer year
  let stmtYear: number | null = null;
  const feePeriod = txt.match(
    /(?:Fee|Statement)\s+period\s+\d{1,2}\/\d{1,2}\/(\d{4})\s*[-–—]\s*\d{1,2}\/\d{1,2}\/(\d{4})/i
  );
  if (feePeriod) {
    stmtYear = Number(feePeriod[2]);
  }
  if (!stmtYear) {
    const namedDate = txt.match(
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+(20\d{2})\b/i
    );
    if (namedDate) stmtYear = Number(namedDate[2]);
  }
  if (!stmtYear) {
    const slashYear = txt.match(/\b\d{1,2}\/\d{1,2}\/(20\d{2})\b/);
    if (slashYear) stmtYear = Number(slashYear[1]);
  }
  if (!stmtYear) {
    const years = (txt.match(/\b(20\d{2})\b/g) || [])
      .map(Number)
      .filter((y) => y >= 2010 && y <= 2100);
    if (years.length) {
      stmtYear = years.sort((a, b) => b - a)[0];
    }
  }

  // 2) Infer month (prefer statement ending date: e.g. 10/27–11/25 is the November statement)
  let stmtMonth: number | null = null;
  const endMonth = txt.match(/Ending\s+balance\s+on\s+(\d{1,2})\/\d{1,2}/i);
  if (endMonth) {
    const mm = Number(endMonth[1]);
    if (mm >= 1 && mm <= 12) stmtMonth = mm;
  }
  if (!stmtMonth) {
    const feeEndMonth = txt.match(
      /(?:Fee|Statement)\s+period\s+\d{1,2}\/\d{1,2}\/\d{4}\s*[-–—]\s*(\d{1,2})\/\d{1,2}\/\d{4}/i
    );
    if (feeEndMonth) {
      const mm = Number(feeEndMonth[1]);
      if (mm >= 1 && mm <= 12) stmtMonth = mm;
    }
  }
  if (!stmtMonth) {
    const named = txt.match(
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+20\d{2}\b/i
    );
    if (named) {
      stmtMonth = MONTH_NAMES[named[1].toLowerCase()] ?? null;
    }
  }
  if (!stmtMonth) {
    const beginMonth = txt.match(
      /Beginning\s+balance\s+on\s+(\d{1,2})\/\d{1,2}/i
    );
    if (beginMonth) {
      const mm = Number(beginMonth[1]);
      if (mm >= 1 && mm <= 12) stmtMonth = mm;
    }
  }
  if (!stmtMonth) {
    const firstMmdd = txt.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (firstMmdd) {
      const mm = Number(firstMmdd[1]);
      if (mm >= 1 && mm <= 12) stmtMonth = mm;
    }
  }

  // 3) Summary balances (Wells Fargo + common US checking/credit formats)
  const moneyRx =
    "[-−]?\\s*\\(?\\$?\\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\\.\\d{2}))\\)?";

  const mBegin =
    txt.match(
      new RegExp(
        `Beginning\\s+balance\\s+on\\s+\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    ) ||
    txt.match(
      new RegExp(
        `(?:Beginning|Opening|Previous)\\s+balance[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    );
  const beginningBalance = mBegin ? parseMoneyString(mBegin[1]) : null;

  const mDeposits =
    txt.match(
      new RegExp(
        `Deposits(?:\\s*\\/\\s*|\\s+and\\s+)Additions[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    ) ||
    txt.match(
      new RegExp(
        `Total\\s+(?:deposits|credits|additions)[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    );
  const totalDeposits = mDeposits ? parsePositiveMoney(mDeposits[1]) : null;

  const mWithdrawals =
    txt.match(
      new RegExp(
        `Withdrawals(?:\\s*\\/\\s*|\\s+and\\s+)Subtractions[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    ) ||
    txt.match(
      new RegExp(
        `Total\\s+(?:withdrawals|debits|subtractions)[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    );
  const totalWithdrawals = mWithdrawals
    ? parsePositiveMoney(mWithdrawals[1])
    : null;

  const mEnding =
    txt.match(
      new RegExp(
        `Ending\\s+balance\\s+on\\s+\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    ) ||
    txt.match(
      new RegExp(
        `(?:Ending|Closing|New)\\s+balance[^\\d\\n$-]{0,30}${moneyRx}`,
        "i"
      )
    );
  const endingBalance = mEnding ? parseMoneyString(mEnding[1]) : null;

  return {
    stmtYear,
    stmtMonth,
    beginningBalance,
    totalDeposits,
    totalWithdrawals,
    endingBalance,
  };
}

/* ---------------- Coordinate-aware PDF layout model ---------------- */

type PdfTextItem = {
  str?: string;
  transform?: number[];
  width?: number;
};

type PdfPageData = {
  getTextContent: (opts?: {
    normalizeWhitespace?: boolean;
    disableCombineTextItems?: boolean;
  }) => Promise<{ items: PdfTextItem[] }>;
};

export type PositionedItem = {
  str: string;
  x: number;
  y: number;
  right: number;
  width: number;
};

export type VisualRow = {
  y: number;
  items: PositionedItem[];
  text: string;
};

type ColSpan = {
  left: number;
  right: number;
  center: number;
};

type ColumnLayout = {
  date?: ColSpan;
  checkNum?: ColSpan;
  desc?: ColSpan;
  deposit?: ColSpan;
  withdrawal?: ColSpan;
  amount?: ColSpan;
  balance?: ColSpan;
  firstMoneyLeft: number;
};

const MONEY_TOKEN_ONLY_RX =
  /^(?:[+\-−]\s*)?\(?\$?\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})\)?$|^(?:[+\-−]\s*)?\(?\$?\s*\d+(?:\.\d{2})\)?$/;

const DATE_CELL_RX =
  /^(?:(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:,?\s*(\d{2,4}))?)$/i;

const PAGE_NOISE_RX =
  /^(?:Page\s+\d+\s+of\s+\d+|Account\s+number\s*:|Wells\s+Fargo\s+.*Checking|Transaction\s+history\s*\(continued\)|Questions\?|Available\s+by\s+phone|Online\s*:|Write\s*:|TTY\/TDD|©\s*\d{4})/i;

const SECTION_STOP_RX =
  /^(?:Monthly\s+service\s+fee\s+summary|Summary\s+of\s+checks\s+written|Checks\s+written\b|Account\s+transaction\s+fees\s+summary|Worksheet\s+to\s+balance|Important\s+Account\s+Information|General\s+statement\s+policies|Daily\s+(?:ending|ledger)?\s*balance(?:\s+summary)?|Ending\s+daily\s+balance\s+summary|Interest\s+summary|Overdraft\s+and\s+Returned\s+Item\s+Fees|Fee\s+summary)/i;

const TX_TABLE_STOP_ROW_RX =
  /^(?:Totals\b|Ending\s+balance\s+on\b|Beginning\s+balance\s+on\b|Total\s+(?:deposits|withdrawals|additions|subtractions|credits|debits|purchases|payments|checks)\b)/i;

const CREDIT_SECTION_RX =
  /^(?:Deposits\s+and\s+(?:other\s+)?additions|Deposits\s*\/\s*Additions|Payments\s+and\s+(?:other\s+)?credits|Credits\s+and\s+adjustments)\b/i;

const DEBIT_SECTION_RX =
  /^(?:Withdrawals\s+and\s+(?:other\s+)?subtractions|Withdrawals\s*\/\s*Subtractions|Checks\s+paid|Purchases(?:\s+and\s+adjustments)?|ATM\s*&?\s*Debit\s+Card\s+Withdrawals|Electronic\s+Withdrawals|Other\s+Withdrawals)\b/i;

const CASHBACK_RX = /Purchase\s+with\s+Cash\s*Back\b/i;

const DEP_HEURISTIC_RX =
  /\b(pay\s*roll|direct\s*deposit|e\s*deposit|edeposit|ach\s*credit|vacp\s*treas|treas\s*310|us\s*treas|irs\s*treas|ssa|social\s*security|mobile\s*deposit|branch\s*deposit|check\s*deposit|zelle\s*(from|credit)|online\s*transfer\s*from|inst\s*xfer\s*from|xfer\s*from|credit\s*interest|interest\s*(payment|credit)|refund|reversal|return|payment\s*received)\b/i;

const DEBIT_HEURISTIC_RX =
  /\b(online\s*transfer\s*to|inst\s*xfer\s*to|xfer\s*to|zelle\s*(to|payment)|ach\s*debit|epay|e-?pay|card\s*payment|crd\s*epay|credit\s*card\s*pmt)\b/i;

function mergeSpan(a: ColSpan | undefined, b: ColSpan): ColSpan {
  if (!a) return b;
  const left = Math.min(a.left, b.left);
  const right = Math.max(a.right, b.right);
  return { left, right, center: (left + right) / 2 };
}

function itemSpan(it: PositionedItem): ColSpan {
  const w = it.width > 0 ? it.width : Math.max(12, it.str.length * 4.8);
  return {
    left: it.x,
    right: it.x + w,
    center: it.x + w / 2,
  };
}

function normalizeTextSpace(s: string): string {
  return s
    .replace(/\u00A0/g, " ")
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildVisualRows(rawItems: PdfTextItem[]): VisualRow[] {
  const positioned: PositionedItem[] = [];
  for (const item of rawItems) {
    const str = normalizeTextSpace(item.str ?? "");
    if (!str) continue;
    const x = Array.isArray(item.transform)
      ? Number(item.transform[4]) || 0
      : 0;
    const y = Array.isArray(item.transform)
      ? Number(item.transform[5]) || 0
      : 0;
    const width =
      typeof item.width === "number" && item.width > 0
        ? item.width
        : str.length * 4.8;
    positioned.push({ str, x, y, width, right: x + width });
  }

  // Sort top-to-bottom (y descending), then left-to-right (x ascending)
  positioned.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 2.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: VisualRow[] = [];
  for (const it of positioned) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - it.y) <= 2.5) {
      last.items.push(it);
    } else {
      rows.push({ y: it.y, items: [it], text: "" });
    }
  }

  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    // Join items with spacing that keeps words clean
    let line = "";
    let prevRight: number | null = null;
    for (const it of row.items) {
      if (prevRight !== null) {
        const gap = it.x - prevRight;
        line += gap > 14 ? "  " : gap > 1.5 ? " " : "";
      }
      line += it.str;
      prevRight = it.right;
    }
    row.text = line.trim();
  }

  return rows.filter((r) => r.text.length > 0);
}

/**
 * Detect a 1-line or 2-line transaction table column header (e.g. Wells Fargo
 * stacked "Deposits/ / Additions | Withdrawals/ / Subtractions | Ending daily / balance").
 */
function detectColumnHeader(
  rows: VisualRow[],
  index: number
): { layout: ColumnLayout; consumedRows: number } | null {
  const row0 = rows[index];
  const row1 = rows[index + 1];

  const tryParseHeader = (
    items: PositionedItem[],
    combinedText: string
  ): ColumnLayout | null => {
    const lower = combinedText.toLowerCase();
    // Must contain Date and at least one money column keyword
    if (!/\bdate\b/.test(lower)) return null;
    const hasMoneyHeader =
      /\b(deposits?|additions?|credits?|withdrawals?|subtractions?|debits?|amount)\b/.test(
        lower
      );
    if (!hasMoneyHeader) return null;
    // Reject narrative sentences that just happen to contain the words "date" and "amount"
    if (combinedText.length > 140) return null;

    let date: ColSpan | undefined;
    let checkNum: ColSpan | undefined;
    let desc: ColSpan | undefined;
    let deposit: ColSpan | undefined;
    let withdrawal: ColSpan | undefined;
    let amount: ColSpan | undefined;
    let balance: ColSpan | undefined;

    for (const it of items) {
      const t = it.str.toLowerCase().trim();
      const sp = itemSpan(it);

      if (/^(?:trans\.?|post(?:ing)?)?\s*date$/.test(t)) {
        date = mergeSpan(date, sp);
      } else if (
        /^(?:check|chk)(?:\s*(?:number|num|no\.?|#))?$|^number$/.test(t)
      ) {
        checkNum = mergeSpan(checkNum, sp);
      } else if (
        /^(?:description|transaction|activity|details|merchant|payee)$/.test(t)
      ) {
        desc = mergeSpan(desc, sp);
      } else if (
        /^(?:deposits?\/?additions?|deposits?\/?|additions?|credits?)$/.test(t)
      ) {
        deposit = mergeSpan(deposit, sp);
      } else if (
        /^(?:withdrawals?\/?subtractions?|withdrawals?\/?|subtractions?|debits?)$/.test(
          t
        )
      ) {
        withdrawal = mergeSpan(withdrawal, sp);
      } else if (/^amount$/.test(t)) {
        amount = mergeSpan(amount, sp);
      } else if (
        /^(?:ending\s+daily\s+balance|ending\s+daily|daily\s+balance|running\s+balance|balance)$/.test(
          t
        ) ||
        (/\bbalance\b/.test(lower) && /^(?:ending|daily|running)$/.test(t))
      ) {
        balance = mergeSpan(balance, sp);
      }
    }

    // Also handle headers where a single text chunk has multiple words like "Deposits/Additions"
    if (!deposit && !withdrawal && !amount) {
      for (const it of items) {
        const t = it.str.toLowerCase();
        const sp = itemSpan(it);
        if (
          /\b(deposits?|additions?|credits?)\b/.test(t) &&
          !/\b(withdrawals?|debits?)\b/.test(t)
        ) {
          deposit = mergeSpan(deposit, sp);
        } else if (/\b(withdrawals?|subtractions?|debits?)\b/.test(t)) {
          withdrawal = mergeSpan(withdrawal, sp);
        } else if (/\bamount\b/.test(t)) {
          amount = mergeSpan(amount, sp);
        } else if (/\bbalance\b/.test(t)) {
          balance = mergeSpan(balance, sp);
        }
      }
    }

    const moneyCols = [deposit, withdrawal, amount].filter(
      (c): c is ColSpan => !!c
    );
    if (!moneyCols.length) return null;

    // Reject check-summary / fee-summary mini-tables like "Number | Date | Amount"
    // that have no Description column and no Deposits/Withdrawals columns.
    if (!desc && !deposit && !withdrawal) return null;

    const firstMoneyLeft = Math.min(...moneyCols.map((c) => c.left));
    return {
      date,
      checkNum,
      desc,
      deposit,
      withdrawal,
      amount,
      balance,
      firstMoneyLeft,
    };
  };

  // Try 2-line stacked header first if row1 is close vertically (<= 18pt) and has no date values
  if (
    row1 &&
    Math.abs(row0.y - row1.y) <= 18 &&
    !DATE_CELL_RX.test(row1.items[0]?.str ?? "") &&
    !row1.items.some((it) => MONEY_TOKEN_ONLY_RX.test(it.str))
  ) {
    const combinedItems = [...row0.items, ...row1.items];
    const combinedText = `${row0.text} ${row1.text}`;
    const hasPart1 =
      /\b(deposits?\/?|withdrawals?\/?|ending\s+daily|check|date|description)\b/i.test(
        row0.text
      );
    const hasPart2 =
      /\b(additions?|subtractions?|balance|number|date|description|credits?|debits?)\b/i.test(
        row1.text
      );
    if (hasPart1 && hasPart2) {
      const twoLine = tryParseHeader(combinedItems, combinedText);
      if (twoLine) {
        return { layout: twoLine, consumedRows: 2 };
      }
    }
  }

  const oneLine = tryParseHeader(row0.items, row0.text);
  if (oneLine) {
    return { layout: oneLine, consumedRows: 1 };
  }

  return null;
}

type MoneyKind = "deposit" | "withdrawal" | "amount" | "balance";

function classifyMoneyColumn(
  item: PositionedItem,
  layout: ColumnLayout
): MoneyKind | null {
  const candidates: Array<{ kind: MoneyKind; span: ColSpan }> = [];
  if (layout.deposit)
    candidates.push({ kind: "deposit", span: layout.deposit });
  if (layout.withdrawal)
    candidates.push({ kind: "withdrawal", span: layout.withdrawal });
  if (layout.amount) candidates.push({ kind: "amount", span: layout.amount });
  if (layout.balance)
    candidates.push({ kind: "balance", span: layout.balance });

  if (!candidates.length) return null;
  candidates.sort((a, b) => a.span.left - b.span.left);

  // Must be in the money zone (not a dollar figure embedded inside the left description column)
  const itemCenter = (item.x + item.right) / 2;
  if (item.right < layout.firstMoneyLeft - 14) {
    return null;
  }

  // Numbers in bank tables are right-aligned under their column header's right edge,
  // or centered inside the column span. Compare both right-edge and center distance.
  let best: { kind: MoneyKind; dist: number } | null = null;
  for (const c of candidates) {
    const inside = item.right >= c.span.left - 8 && item.x <= c.span.right + 12;
    const rightDist = Math.abs(item.right - c.span.right);
    const centerDist = Math.abs(itemCenter - c.span.center);
    const dist = inside
      ? Math.min(rightDist, centerDist) * 0.5
      : Math.min(rightDist, centerDist);
    if (!best || dist < best.dist) {
      best = { kind: c.kind, dist };
    }
  }

  return best ? best.kind : null;
}

function formatMmDd(rawDate: string): string | null {
  const m = rawDate.trim().match(DATE_CELL_RX);
  if (!m) return null;
  let mm: number;
  let dd: number;
  if (m[1] && m[2]) {
    mm = Number(m[1]);
    dd = Number(m[2]);
  } else if (m[4] && m[5]) {
    const mon = MONTH_NAMES[m[4].toLowerCase()];
    if (!mon) return null;
    mm = mon;
    dd = Number(m[5]);
  } else {
    return null;
  }
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return `${String(mm).padStart(2, "0")}/${String(dd).padStart(2, "0")}`;
}

type DraftPdfTx = {
  date: string;
  checkNum?: string;
  descParts: string[];
  amount: number | null;
  polaritySource: "column" | "sign" | "section" | "heuristic";
  rawLines: string[];
};

function expandAndFinalizeTx(
  draft: DraftPdfTx,
  index: number
): ParsedStatementTransaction[] {
  if (draft.amount === null || draft.amount === 0) return [];
  const joinedDesc = draft.descParts.join(" ").replace(/\s+/g, " ").trim();
  const fullDesc =
    draft.checkNum && !new RegExp(`\\b${draft.checkNum}\\b`).test(joinedDesc)
      ? `Check #${draft.checkNum}${joinedDesc && !/^check$/i.test(joinedDesc) ? ` ${joinedDesc}` : ""}`
      : joinedDesc ||
        (draft.checkNum ? `Check #${draft.checkNum}` : "Transaction");

  const cardLast4 = extractCardLast4(fullDesc) || undefined;
  const user = cardLast4 ? userFromLast4(cardLast4) : undefined;
  const raw = draft.rawLines.join(" | ");
  const dateKey = draft.date.replace("/", "");

  // Cash back split: "Purchase with Cash Back $ 60.00" with gross withdrawal -161.13
  if (draft.amount < 0 && CASHBACK_RX.test(fullDesc)) {
    const cbMatch = fullDesc.match(
      /cash\s*back\s*\$?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.\d{2})?)/i
    );
    const cashback = cbMatch ? Number(cbMatch[1].replace(/,/g, "")) : 0;
    const gross = Math.abs(draft.amount);
    if (cashback > 0 && cashback < gross) {
      const spend = +(gross - cashback).toFixed(2);
      const cbRounded = +cashback.toFixed(2);
      const out: ParsedStatementTransaction[] = [];
      if (spend > 0) {
        out.push({
          id: `pdf-${index}-a-${dateKey}-${Math.round(spend * 100)}`,
          date: draft.date,
          description: fullDesc,
          amount: -spend,
          cardLast4,
          user: user && user !== "Unknown" ? user : undefined,
          raw,
          polaritySource: draft.polaritySource,
          parseNotes: ["cashback-split"],
        });
      }
      out.push({
        id: `pdf-${index}-b-${dateKey}-${Math.round(cbRounded * 100)}`,
        date: draft.date,
        description: `${fullDesc} (Cash back $${cbRounded.toFixed(2)})`,
        amount: -cbRounded,
        cardLast4,
        user: user && user !== "Unknown" ? user : undefined,
        raw,
        polaritySource: draft.polaritySource,
        parseNotes: ["cashback-split"],
      });
      return out;
    }
  }

  return [
    {
      id: `pdf-${index}-${dateKey}-${Math.round(Math.abs(draft.amount) * 100)}`,
      date: draft.date,
      description: fullDesc,
      amount: +draft.amount.toFixed(2),
      cardLast4,
      user: user && user !== "Unknown" ? user : undefined,
      raw,
      polaritySource: draft.polaritySource,
    },
  ];
}

function inferSignedAmountFromText(
  rawToken: string,
  desc: string,
  sectionHint: "credit" | "debit" | null
): { amount: number; source: "sign" | "section" | "heuristic" } | null {
  const parsed = parseMoneyString(rawToken);
  if (parsed === null || parsed === 0) return null;

  // Explicit sign in token (-42.19 or (42.19) or +42.19)
  const trimmed = rawToken.trim();
  if (/^[-−(]/.test(trimmed)) {
    return { amount: -Math.abs(parsed), source: "sign" };
  }
  if (/^\+/.test(trimmed)) {
    return { amount: Math.abs(parsed), source: "sign" };
  }

  if (sectionHint === "credit") {
    return { amount: Math.abs(parsed), source: "section" };
  }
  if (sectionHint === "debit") {
    return { amount: -Math.abs(parsed), source: "section" };
  }

  const dlow = desc.toLowerCase();
  if (DEBIT_HEURISTIC_RX.test(dlow)) {
    return { amount: -Math.abs(parsed), source: "heuristic" };
  }
  if (DEP_HEURISTIC_RX.test(dlow)) {
    return { amount: Math.abs(parsed), source: "heuristic" };
  }
  return { amount: -Math.abs(parsed), source: "heuristic" };
}

/**
 * Extract structured transactions directly from positioned PDF rows across all pages.
 * Handles multi-line descriptions, multi-page table continuations, column-driven
 * Deposit/Withdrawal polarity, ending daily balance exclusion, and non-transaction
 * section filtering (Account Summary, Fee Summary, Checks Summary, Legal disclosures).
 */
export function extractTransactionsFromPdfPages(pageRowsList: VisualRow[][]): {
  transactions: ParsedStatementTransaction[];
  parserMode: "columns" | "lines" | "none";
  totalsFromTable: { deposits: number | null; withdrawals: number | null };
} {
  let layout: ColumnLayout | null = null;
  let inTable = false;
  let inIgnoredSection = false;
  let sectionHint: "credit" | "debit" | null = null;
  let currentDate: string | null = null;
  let active: DraftPdfTx | null = null;
  const finalized: DraftPdfTx[] = [];
  let totalsDeposits: number | null = null;
  let totalsWithdrawals: number | null = null;

  const flushActive = () => {
    if (active && active.amount !== null) {
      finalized.push(active);
    }
    active = null;
  };

  for (const rows of pageRowsList) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const text = row.text;

      // Always skip running page headers/footers without breaking active transaction across pages
      if (PAGE_NOISE_RX.test(text)) {
        continue;
      }

      // Explicit transaction history heading clears ignored-section lock
      if (/^(?:Transaction\s+history|Account\s+activity)\b/i.test(text)) {
        inIgnoredSection = false;
      }

      // Check for trailing non-transaction sections (Monthly service fee summary, Summary of checks written, etc.)
      if (SECTION_STOP_RX.test(text)) {
        flushActive();
        inTable = false;
        inIgnoredSection = true;
        sectionHint = null;
        continue;
      }

      if (inIgnoredSection) {
        continue;
      }

      // Track credit/debit sub-sections for banks that split Deposits vs Withdrawals into separate tables
      if (
        CREDIT_SECTION_RX.test(text) &&
        !MONEY_TOKEN_ONLY_RX.test(row.items[row.items.length - 1]?.str ?? "")
      ) {
        sectionHint = "credit";
      } else if (
        DEBIT_SECTION_RX.test(text) &&
        !MONEY_TOKEN_ONLY_RX.test(row.items[row.items.length - 1]?.str ?? "")
      ) {
        sectionHint = "debit";
      }

      // Detect table column header (1-line or 2-line)
      const headerHit = detectColumnHeader(rows, i);
      if (headerHit) {
        // If this is a brand new table (not a page-break continuation), flush active
        if (!inTable) flushActive();
        layout = headerHit.layout;
        inTable = true;
        i += headerHit.consumedRows - 1;
        continue;
      }

      if (!inTable || !layout) continue;

      // Table footer row ("Totals $X $Y", "Ending balance on 8/31 ...")
      if (TX_TABLE_STOP_ROW_RX.test(text)) {
        flushActive();
        if (/^Totals\b/i.test(text)) {
          for (const it of row.items) {
            if (!MONEY_TOKEN_ONLY_RX.test(it.str)) continue;
            const col = classifyMoneyColumn(it, layout);
            const val = parsePositiveMoney(it.str);
            if (col === "deposit" && val !== null) totalsDeposits = val;
            if (col === "withdrawal" && val !== null) totalsWithdrawals = val;
          }
          inTable = false;
          // Full checking Transaction History has reached its Totals row; ignore trailing recap tables
          if (layout.deposit && layout.withdrawal) {
            inIgnoredSection = true;
          }
        }
        continue;
      }

      // Partition items in this row by column geometry
      let rowDate: string | null = null;
      let rowCheckNum: string | undefined;
      const descTokens: string[] = [];
      let depositAmt: number | null = null;
      let withdrawalAmt: number | null = null;
      let singleAmtRaw: string | null = null;

      for (let k = 0; k < row.items.length; k++) {
        const it = row.items[k];
        const str = it.str;

        // 1) Date cell near date column (or leftmost item)
        const nearDateCol = layout.date
          ? it.x <= layout.date.right + 24
          : k === 0 && it.x < layout.firstMoneyLeft - 40;
        if (!rowDate && nearDateCol && DATE_CELL_RX.test(str)) {
          rowDate = formatMmDd(str);
          continue;
        }

        // Also handle combined "8/1 Purchase authorized..." if pdf.js merged date + description into one item
        if (!rowDate && nearDateCol && /^\d{1,2}\/\d{1,2}\s+\S/.test(str)) {
          const m = str.match(/^(\d{1,2}\/\d{1,2})\s+(.+)$/);
          if (m) {
            const parsedDate = formatMmDd(m[1]);
            if (parsedDate) {
              rowDate = parsedDate;
              descTokens.push(m[2].trim());
              continue;
            }
          }
        }

        // 2) Check number cell near Check Number column
        if (
          layout.checkNum &&
          !rowCheckNum &&
          /^\d{2,7}$/.test(str) &&
          it.x >= layout.checkNum.left - 12 &&
          it.right <= layout.checkNum.right + 20
        ) {
          rowCheckNum = str;
          continue;
        }

        // 3) Money column cell (strictly in money zone right of description)
        if (MONEY_TOKEN_ONLY_RX.test(str)) {
          const col = classifyMoneyColumn(it, layout);
          if (col === "deposit") {
            const val = parsePositiveMoney(str);
            if (val !== null) depositAmt = val;
            continue;
          }
          if (col === "withdrawal") {
            const val = parsePositiveMoney(str);
            if (val !== null) withdrawalAmt = val;
            continue;
          }
          if (col === "amount") {
            singleAmtRaw = str;
            continue;
          }
          if (col === "balance") {
            // Ending daily balance column — skip so it never contaminates description or amount
            continue;
          }
        }

        // 4) Description text
        descTokens.push(str);
      }

      const rowDesc = descTokens.join(" ").replace(/\s+/g, " ").trim();

      // Determine signed amount for this row (if any)
      let rowAmount: number | null = null;
      let rowPolaritySource: DraftPdfTx["polaritySource"] = "heuristic";

      if (depositAmt !== null && depositAmt > 0) {
        rowAmount = depositAmt;
        rowPolaritySource = "column";
      } else if (withdrawalAmt !== null && withdrawalAmt > 0) {
        rowAmount = -withdrawalAmt;
        rowPolaritySource = "column";
      } else if (singleAmtRaw !== null) {
        const inferred = inferSignedAmountFromText(
          singleAmtRaw,
          rowDesc || (active?.descParts.join(" ") ?? ""),
          sectionHint
        );
        if (inferred) {
          rowAmount = inferred.amount;
          rowPolaritySource = inferred.source;
        }
      }

      // Skip rows that only had an ending daily balance with no date/desc/amount
      if (!rowDate && !rowDesc && rowAmount === null && !rowCheckNum) {
        continue;
      }

      if (rowDate) {
        currentDate = rowDate;
      }

      // Decision: start a new transaction OR continue the active transaction
      const startsNewTx =
        !!rowDate ||
        (rowAmount !== null && active !== null && active.amount !== null) ||
        (active === null && rowAmount !== null && currentDate !== null);

      if (startsNewTx) {
        flushActive();
        const txDate = rowDate ?? currentDate;
        if (!txDate) continue;
        active = {
          date: txDate,
          checkNum: rowCheckNum,
          descParts: rowDesc ? [rowDesc] : [],
          amount: rowAmount,
          polaritySource: rowPolaritySource,
          rawLines: [text],
        };
      } else if (active) {
        if (rowCheckNum && !active.checkNum) active.checkNum = rowCheckNum;
        if (rowDesc) active.descParts.push(rowDesc);
        if (rowAmount !== null && active.amount === null) {
          active.amount = rowAmount;
          active.polaritySource = rowPolaritySource;
        }
        active.rawLines.push(text);
      }
    }
  }

  flushActive();

  if (finalized.length > 0) {
    const transactions: ParsedStatementTransaction[] = [];
    finalized.forEach((draft, idx) => {
      transactions.push(...expandAndFinalizeTx(draft, idx));
    });
    return {
      transactions,
      parserMode: "columns",
      totalsFromTable: {
        deposits: totalsDeposits,
        withdrawals: totalsWithdrawals,
      },
    };
  }

  return {
    transactions: [],
    parserMode: "none",
    totalsFromTable: {
      deposits: totalsDeposits,
      withdrawals: totalsWithdrawals,
    },
  };
}

export async function parsePdfStatementBuffer(
  buffer: Buffer
): Promise<Extract<ParsedStatementResponse, { kind: "pdf" }>> {
  // Import inner lib directly to avoid pdf-parse/index.js reading ./test/data on load
  const pdfModule = (await import("pdf-parse/lib/pdf-parse.js")) as unknown as {
    default?: (
      dataBuffer: Buffer,
      options?: {
        pagerender?: (pageData: PdfPageData) => Promise<string>;
      }
    ) => Promise<{ numpages: number; text: string }>;
  };
  const pdfParseFn =
    typeof pdfModule === "function"
      ? (pdfModule as unknown as (
          dataBuffer: Buffer,
          options?: {
            pagerender?: (pageData: PdfPageData) => Promise<string>;
          }
        ) => Promise<{ numpages: number; text: string }>)
      : pdfModule.default;

  if (typeof pdfParseFn !== "function") {
    throw new Error("PDF parser failed to initialize.");
  }

  const collectedPages: string[] = [];
  const pageRowsList: VisualRow[][] = [];

  const result = await pdfParseFn(buffer, {
    pagerender: async (pageData: PdfPageData) => {
      const content = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });

      const rows = buildVisualRows(content.items);
      pageRowsList.push(rows);

      const pageText = rows
        .map((r) => r.text)
        .join("\n")
        .trim();
      if (pageText) {
        collectedPages.push(pageText);
      }
      return pageText;
    },
  });

  const pages = collectedPages.length
    ? collectedPages
    : result.text
        .split(/\f+/)
        .map((p) => p.trim())
        .filter(Boolean);

  if (!pages.length) {
    throw new Error(
      "No selectable text was found in this PDF. If it is a scanned image PDF, export a CSV or digital PDF from your bank."
    );
  }

  const detected = extractStatementSummary(pages.join("\n"));
  const structured = extractTransactionsFromPdfPages(pageRowsList);

  // Fill in detected totals from the Transaction History "Totals" row if Page 1 didn't have them
  if (
    detected.totalDeposits === null &&
    structured.totalsFromTable.deposits !== null
  ) {
    detected.totalDeposits = structured.totalsFromTable.deposits;
  }
  if (
    detected.totalWithdrawals === null &&
    structured.totalsFromTable.withdrawals !== null
  ) {
    detected.totalWithdrawals = structured.totalsFromTable.withdrawals;
  }

  const parsedDeposits = +structured.transactions
    .filter((t) => t.amount > 0)
    .reduce((s, t) => s + t.amount, 0)
    .toFixed(2);
  const parsedWithdrawals = +structured.transactions
    .filter((t) => t.amount < 0)
    .reduce((s, t) => s + Math.abs(t.amount), 0)
    .toFixed(2);

  const depositsDelta =
    detected.totalDeposits !== null
      ? +(parsedDeposits - detected.totalDeposits).toFixed(2)
      : null;
  const withdrawalsDelta =
    detected.totalWithdrawals !== null
      ? +(parsedWithdrawals - detected.totalWithdrawals).toFixed(2)
      : null;

  const exactMatch =
    structured.transactions.length > 0 &&
    (depositsDelta === null || Math.abs(depositsDelta) <= 0.01) &&
    (withdrawalsDelta === null || Math.abs(withdrawalsDelta) <= 0.01) &&
    (depositsDelta !== null || withdrawalsDelta !== null);

  return {
    kind: "pdf",
    pageCount: pages.length,
    pages,
    transactions: structured.transactions,
    parserMode: structured.parserMode,
    reconciliation: {
      parsedDeposits,
      parsedWithdrawals,
      depositsDelta,
      withdrawalsDelta,
      exactMatch,
    },
    detected,
  };
}

/* --------------------- RFC-4180 CSV parser ---------------------- */

function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const text = csvText.replace(/^\uFEFF/, ""); // strip UTF-8 BOM

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      field = "";
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function parseDateCell(
  raw: string
): { mmdd: string; year: number | null; month: number } | null {
  const s = (raw || "").trim();
  // YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        mmdd: `${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}`,
        year: y,
        month: m,
      };
    }
  }
  // MM/DD/YYYY or MM-DD-YY or MM/DD
  const us = s.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  if (us) {
    const m = Number(us[1]);
    const d = Number(us[2]);
    let y: number | null = null;
    if (us[3]) {
      const n = Number(us[3]);
      y = n < 100 ? 2000 + n : n;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        mmdd: `${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}`,
        year: y,
        month: m,
      };
    }
  }
  return null;
}

export function parseCsvStatementText(
  csvText: string
): Extract<ParsedStatementResponse, { kind: "csv" }> {
  const matrix = parseCsvMatrix(csvText);
  if (!matrix.length) {
    throw new Error("CSV file is empty.");
  }

  const firstRow = matrix[0];
  const firstRowDate = parseDateCell(firstRow[0] ?? "");
  const hasHeader = !firstRowDate;

  let dateCol = 0;
  let descCol = -1;
  let amountCol = -1;
  let debitCol = -1;
  let creditCol = -1;

  if (hasHeader) {
    const headers = firstRow.map((h) => h.toLowerCase().trim());
    dateCol = headers.findIndex((h) =>
      /(?:^|\b)(?:post(?:ing|ed)?\s*)?date(?:\b|$)/.test(h)
    );
    if (dateCol < 0) dateCol = 0;

    descCol = headers.findIndex((h) =>
      /(description|merchant|payee|memo|details|name|narrative)/.test(h)
    );
    amountCol = headers.findIndex((h) => /^(?:amount|amt|value)$/.test(h));
    if (amountCol < 0) {
      amountCol = headers.findIndex((h) => /\bamount\b/.test(h));
    }
    debitCol = headers.findIndex((h) =>
      /\b(debit|withdrawal|outflow)\b/.test(h)
    );
    creditCol = headers.findIndex((h) => /\b(credit|deposit|inflow)\b/.test(h));
  } else {
    // Headerless Wells Fargo CSV format:
    // ["MM/DD/YYYY", "-42.19", "*", "", "PURCHASE AUTHORIZED ON ..."]
    dateCol = 0;
    amountCol = 1;
    descCol = firstRow.length >= 5 ? 4 : firstRow.length - 1;
  }

  const dataRows = hasHeader ? matrix.slice(1) : matrix;
  const transactions: ParsedStatementTransaction[] = [];
  const monthCounts = new Map<string, number>();

  for (let i = 0; i < dataRows.length; i++) {
    const cells = dataRows[i];
    const parsedDate = parseDateCell(cells[dateCol] ?? "");
    if (!parsedDate) continue;

    let amount: number | null = null;
    if (amountCol >= 0 && cells[amountCol]) {
      amount = parseMoneyString(cells[amountCol]);
    } else {
      const debit = debitCol >= 0 ? parsePositiveMoney(cells[debitCol]) : null;
      const credit =
        creditCol >= 0 ? parsePositiveMoney(cells[creditCol]) : null;
      if (credit !== null && credit > 0) amount = credit;
      else if (debit !== null && debit > 0) amount = -debit;
    }

    if (amount === null || amount === 0) continue;

    let desc = descCol >= 0 ? (cells[descCol] ?? "").trim() : "";
    if (!desc) {
      // Fallback: pick the longest non-date, non-amount cell
      desc =
        cells
          .filter((_, idx) => idx !== dateCol && idx !== amountCol)
          .sort((a, b) => b.length - a.length)[0] ?? "Transaction";
    }

    const cardLast4 = extractCardLast4(desc) || undefined;
    const user = cardLast4 ? userFromLast4(cardLast4) : undefined;
    transactions.push({
      id: `csv-${i}-${parsedDate.mmdd.replace("/", "")}-${Math.round(Math.abs(amount) * 100)}`,
      date: parsedDate.mmdd,
      description: desc,
      amount,
      cardLast4,
      user: user && user !== "Unknown" ? user : undefined,
      raw: cells.join(", "),
      polaritySource: "sign",
    });

    if (parsedDate.year) {
      const key = `${parsedDate.year}-${parsedDate.month}`;
      monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1);
    } else {
      const key = `0-${parsedDate.month}`;
      monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1);
    }
  }

  if (!transactions.length) {
    throw new Error(
      "Could not find any valid transactions in this CSV. Expected Date, Description, and Amount (or Debit/Credit) columns."
    );
  }

  let stmtYear: number | null = null;
  let stmtMonth: number | null = null;
  let bestCount = -1;
  for (const [k, cnt] of monthCounts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      const [yStr, mStr] = k.split("-");
      const y = Number(yStr);
      const m = Number(mStr);
      stmtYear = y > 0 ? y : null;
      stmtMonth = m >= 1 && m <= 12 ? m : null;
    }
  }

  const totalDeposits = +transactions
    .filter((t) => t.amount > 0)
    .reduce((s, t) => s + t.amount, 0)
    .toFixed(2);
  const totalWithdrawals = +transactions
    .filter((t) => t.amount < 0)
    .reduce((s, t) => s + Math.abs(t.amount), 0)
    .toFixed(2);

  return {
    kind: "csv",
    rowCount: transactions.length,
    transactions,
    detected: {
      stmtYear,
      stmtMonth,
      beginningBalance: null,
      totalDeposits,
      totalWithdrawals,
      endingBalance: null,
    },
  };
}
