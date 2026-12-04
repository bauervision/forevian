// lib/useActiveStatementId.ts
"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { readIndex, readCurrentId } from "@/lib/statements";
import { useSelectedStatementId } from "@/lib/useClientSearchParams";
import { CLOUD_SYNC_EVENT } from "@/lib/householdSync";

export function useActiveStatementId() {
  const pathname = usePathname();
  const isDemo = pathname?.startsWith("/demo") ?? false;
  const selectedId = useSelectedStatementId(); // URL (non-demo) or LS (demo)
  const [id, setId] = useState<string>("");
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    if (isDemo) return;
    const onSync = () => setSyncTick((t) => t + 1);
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [isDemo]);

  useEffect(() => {
    const idx = readIndex();
    const list = Object.values(idx).sort(
      (a, b) => b.stmtYear - a.stmtYear || b.stmtMonth - a.stmtMonth
    );
    const latestWithData = list.find(
      (s) => (s?.cachedTx?.length || 0) > 0 || (s?.pagesRaw?.length || 0) > 0
    );
    const saved = readCurrentId();
    const next = (
      selectedId ||
      saved ||
      latestWithData?.id ||
      list[0]?.id ||
      ""
    ).trim();
    setId(next);
  }, [selectedId, isDemo, syncTick]);

  return id;
}
