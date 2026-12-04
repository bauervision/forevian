// lib/useBurnPrefs.ts
"use client";
import * as React from "react";
import { readBurnExclusions, readBurnExcludedCats } from "@/lib/burn-utils";
import { CLOUD_SYNC_EVENT } from "@/lib/householdSync";

export function useBurnPrefs(
  spender: string,
  statementId: string | undefined,
  period: "CURRENT" | "YTD"
) {
  const [txSet, setTx] = React.useState<Set<string>>(new Set());
  const [catSet, setCats] = React.useState<Set<string>>(new Set());
  const [version, setVersion] = React.useState(0); // bump to refresh

  // initial load + whenever keys change
  React.useEffect(() => {
    if (!statementId) return;
    setTx(readBurnExclusions(spender, statementId, period));
    setCats(readBurnExcludedCats(spender, statementId, period));
  }, [spender, statementId, period, version]);

  // listen for cross-tab, dialog, or cloud-sync updates
  React.useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (
        e.key.includes("forevian.burnExclusions.v1") ||
        e.key.includes("forevian.burnExcludedCats.v1")
      ) {
        setVersion((v) => v + 1);
      }
    };
    const onCloudSync = () => setVersion((v) => v + 1);
    window.addEventListener("storage", onStorage);
    window.addEventListener(CLOUD_SYNC_EVENT, onCloudSync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CLOUD_SYNC_EVENT, onCloudSync);
    };
  }, []);

  return { txSet, catSet, refresh: () => setVersion((v) => v + 1) };
}
