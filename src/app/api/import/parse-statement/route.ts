// src/app/api/import/parse-statement/route.ts
import { NextResponse } from "next/server";
import {
  parseCsvStatementText,
  parsePdfStatementBuffer,
} from "@/lib/import/serverParse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const entry = formData.get("file");

    if (!entry || typeof entry === "string") {
      return NextResponse.json(
        { error: "Please upload a PDF or CSV bank statement file." },
        { status: 400 }
      );
    }

    const file = entry as File;
    const name = (file.name || "statement").trim();
    const lower = name.toLowerCase();
    const mime = (file.type || "").toLowerCase();

    if (file.size === 0) {
      return NextResponse.json(
        { error: "The selected file is empty." },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "File is too large. Maximum supported size is 15 MB." },
        { status: 413 }
      );
    }

    const isPdf = lower.endsWith(".pdf") || mime === "application/pdf";
    const isCsv =
      lower.endsWith(".csv") ||
      mime === "text/csv" ||
      mime === "application/vnd.ms-excel" ||
      mime === "text/plain";

    if (!isPdf && !isCsv) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Please upload a .pdf or .csv bank statement.",
        },
        { status: 400 }
      );
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    if (isPdf) {
      const parsed = await parsePdfStatementBuffer(buffer);
      return NextResponse.json({
        ok: true,
        fileName: name,
        ...parsed,
      });
    }

    const text = buffer.toString("utf8");
    const parsed = parseCsvStatementText(text);
    return NextResponse.json({
      ok: true,
      fileName: name,
      ...parsed,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to parse the uploaded statement file.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
