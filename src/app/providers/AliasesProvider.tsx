"use client";
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CLOUD_SYNC_EVENT,
  pushMerchantAliasesToCloud,
  type CloudSyncArea,
} from "@/lib/householdSync";

export type AliasRule = {
  id: string;
  pattern: string;
  label: string;
  mode: "contains" | "regex" | "prefix";
};
type AliasesCtx = {
  rules: AliasRule[];
  setRules: (r: AliasRule[]) => void;
  addRule: (r: Omit<AliasRule, "id">) => void;
  removeRule: (id: string) => void;
  applyAlias: (desc: string) => string | null;
};

const LS_KEY = "merchant.aliases.v1";
const Ctx = createContext<AliasesCtx | null>(null);

export function AliasesProvider({ children }: { children: React.ReactNode }) {
  const [rules, setRulesState] = useState<AliasRule[]>([]);
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);

  const loadLocal = React.useCallback(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRulesState(parsed);
      }
    } catch {}
    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    loadLocal();
  }, [loadLocal]);

  useEffect(() => {
    const onSync = (e: Event) => {
      const area = (e as CustomEvent<{ area?: CloudSyncArea }>).detail?.area;
      if (area === "aliases" || area === "all") {
        dirtyRef.current = false;
        loadLocal();
      }
    };
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [loadLocal]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(rules));
    } catch {}
    if (dirtyRef.current) {
      dirtyRef.current = false;
      pushMerchantAliasesToCloud(rules);
    }
  }, [rules]);

  const setRules = (r: AliasRule[]) => {
    dirtyRef.current = true;
    setRulesState(r);
  };
  const addRule = (r: Omit<AliasRule, "id">) => {
    dirtyRef.current = true;
    setRulesState((prev) => [{ id: crypto.randomUUID(), ...r }, ...prev]);
  };
  const removeRule = (id: string) => {
    dirtyRef.current = true;
    setRulesState((prev) => prev.filter((x) => x.id !== id));
  };

  function applyAlias(desc: string): string | null {
    const d = desc.toLowerCase();
    for (const r of rules) {
      if (r.mode === "prefix" && d.startsWith(r.pattern.toLowerCase()))
        return r.label;
      if (r.mode === "contains" && d.includes(r.pattern.toLowerCase()))
        return r.label;
      if (r.mode === "regex") {
        try {
          if (new RegExp(r.pattern, "i").test(desc)) return r.label;
        } catch {}
      }
    }
    return null;
  }

  const value = useMemo(
    () => ({ rules, setRules, addRule, removeRule, applyAlias }),
    [rules]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAliases() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAliases must be used within AliasesProvider");
  return v;
}
