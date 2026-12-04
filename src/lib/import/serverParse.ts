// src/lib/import/serverParse.ts
import { extractCardLast4 } from "@/lib/txEnrich";

export type DetectedStatementMeta = {
  stmtYear: number | null;
  stmtMonth: number | null; // 1..12
  beginningBalance: number | null;
  totalDeposits: number | null;
  totalWithdrawals: number | null;
  endingBalance: number | null;
};

export type ParsedCsvTransaction = {
  id: string;
  date: string; // MM/DD
  description: string;
  amount: number; // + deposit, - withdrawal
  cardLast4?: string;
  raw?: string;
};

export type ParsedStatementResponse =
  | {
      kind: "pdf";
      pageCount: number;
      pages: string[];
      detected: DetectedStatementMeta;
    }
  | {
      kind: "csv";
      rowCount: number;
      transactions: ParsedCsvTransaction[];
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
  const hasLeadingMinus = /^[-−]/.test(s) || /\s[-−]\$?/.test(s);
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
    /Fee\s+period\s+\d{1,2}\/\d{1,2}\/(\d{4})\s*[-–]\s*\d{1,2}\/\d{1,2}\/(\d{4})/i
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

  // 2) Infer month
  let stmtMonth: number | null = null;
  const beginMonth = txt.match(
    /Beginning\s+balance\s+on\s+(\d{1,2})\/\d{1,2}/i
  );
  if (beginMonth) {
    const mm = Number(beginMonth[1]);
    if (mm >= 1 && mm <= 12) stmtMonth = mm;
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
    const firstMmdd = txt.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (firstMmdd) {
      const mm = Number(firstMmdd[1]);
      if (mm >= 1 && mm <= 12) stmtMonth = mm;
    }
  }

  // 3) Summary balances (Wells Fargo + common US checking/credit formats)
  const moneyRx =
    "[-−]?\\(?\\$?\\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\\.\\d{2}))\\)?";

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

type PdfTextItem = {
  str?: string;
  transform?: number[];
};

type PdfPageData = {
  getTextContent: (opts?: {
    normalizeWhitespace?: boolean;
    disableCombineTextItems?: boolean;
  }) => Promise<{ items: PdfTextItem[] }>;
};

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

  const result = await pdfParseFn(buffer, {
    pagerender: async (pageData: PdfPageData) => {
      const content = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });

      let lastY: number | null = null;
      let pageText = "";
      for (const item of content.items) {
        const str = item.str ?? "";
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY === null || y === null || Math.abs(lastY - y) <= 2) {
          pageText +=
            pageText &&
            !pageText.endsWith("\n") &&
            str &&
            !str.startsWith(" ") &&
            !pageText.endsWith(" ")
              ? ` ${str}`
              : str;
        } else {
          pageText += `\n${str}`;
        }
        if (y !== null) lastY = y;
      }

      const trimmed = pageText.trim();
      if (trimmed) {
        collectedPages.push(trimmed);
      }
      return trimmed;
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

  return {
    kind: "pdf",
    pageCount: pages.length,
    pages,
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
  const transactions: ParsedCsvTransaction[] = [];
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
    transactions.push({
      id: `csv-${i}-${parsedDate.mmdd.replace("/", "")}-${Math.round(Math.abs(amount) * 100)}`,
      date: parsedDate.mmdd,
      description: desc,
      amount,
      cardLast4,
      raw: cells.join(", "),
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
