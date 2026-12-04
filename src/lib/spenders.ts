// src/lib/spenders.ts
"use client";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { setWithRev, subscribeDoc, debounce } from "@/lib/fx";
import { useHouseholdId } from "@/app/providers/HouseholdProvider";
import { householdStateDocRef } from "@/lib/household";

export type SpenderMap = Record<string, string>;

const LS_MAP_KEY = "ui.spenders.map.v1";
const LS_FLAGS_KEY = "ui.spenders.flags.v1";
const LEGACY_MAP_KEY = "ui.spenders.v1";

// NEW: canonicalizer (digits only, last 4, zero-pad)
const canonLast4 = (l4: string | number) => {
  const digits = String(l4 ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.slice(-4).padStart(4, "0");
};

type Flags = { singleUser: boolean; setupComplete: boolean };

function loadLocal(): { map: SpenderMap; flags: Flags } {
  // Try new keys
  try {
    const rawMap = localStorage.getItem(LS_MAP_KEY);
    const rawFlags = localStorage.getItem(LS_FLAGS_KEY);
    if (rawMap || rawFlags) {
      const mapRaw = rawMap ? JSON.parse(rawMap) : {};
      const normalized: SpenderMap = {};
      for (const [k, v] of Object.entries(mapRaw || {})) {
        const c = canonLast4(k);
        if (c) normalized[c] = (v as string) || "";
      }
      const f = rawFlags ? JSON.parse(rawFlags) : {};
      return {
        map: normalized,
        flags: {
          singleUser: !!f.singleUser,
          setupComplete: !!f.setupComplete,
        },
      };
    }
  } catch {}

  // LEGACY MIGRATION (old key)
  try {
    const legacy = localStorage.getItem(LEGACY_MAP_KEY);
    if (legacy) {
      const old = JSON.parse(legacy) as SpenderMap;
      const normalized: SpenderMap = {};
      for (const [k, v] of Object.entries(old || {})) {
        const c = canonLast4(k);
        if (c) normalized[c] = (v as string) || "";
      }
      const flags = { singleUser: false, setupComplete: false };
      localStorage.setItem(LS_MAP_KEY, JSON.stringify(normalized));
      localStorage.setItem(LS_FLAGS_KEY, JSON.stringify(flags));
      return { map: normalized, flags };
    }
  } catch {}

  return { map: {}, flags: { singleUser: false, setupComplete: false } };
}

function saveLocal(map: SpenderMap, flags: Flags) {
  try {
    localStorage.setItem(LS_MAP_KEY, JSON.stringify(map));
    localStorage.setItem(LS_FLAGS_KEY, JSON.stringify(flags));
  } catch {}
}

type RemoteDoc = {
  map?: SpenderMap;
  singleUser?: boolean;
  setupComplete?: boolean;
  rev?: number;
};

export function useSpenders() {
  const householdId = useHouseholdId();

  const [map, setMap] = useState<SpenderMap>({});
  const [singleUser, _setSingleUser] = useState<boolean>(false);
  const [setupComplete, _setSetupComplete] = useState<boolean>(false);
  const [ready, setReady] = useState<boolean>(false);
  const localHydratedRef = useRef(false);
  const remoteLoadedRef = useRef(false);
  const dirtyRef = useRef(false);

  // Hydrate from localStorage on client mount (avoids SSR mismatch)
  useEffect(() => {
    const initial = loadLocal();
    setMap(initial.map);
    _setSingleUser(initial.flags.singleUser);
    _setSetupComplete(initial.flags.setupComplete);
    localHydratedRef.current = true;
    if (!householdId) setReady(true);
  }, [householdId]);

  useEffect(() => {
    remoteLoadedRef.current = false;
    if (!householdId) {
      setReady(true);
      return;
    }
    const ref = householdStateDocRef(householdId, "spenders");
    return subscribeDoc<RemoteDoc>(ref, (data) => {
      remoteLoadedRef.current = true;
      if (data) {
        const incomingRaw = (data.map as SpenderMap) ?? {};
        const normalized: SpenderMap = {};
        for (const [k, v] of Object.entries(incomingRaw)) {
          const c = canonLast4(k);
          if (c) normalized[c] = (v as string) || "";
        }

        setMap((prev) => {
          const same = JSON.stringify(prev) === JSON.stringify(normalized);
          return same ? prev : normalized;
        });
        _setSingleUser(!!data.singleUser);
        _setSetupComplete(!!data.setupComplete);
      }
      setReady(true);
    });
  }, [householdId]);

  const saveRemote = useMemo(
    () =>
      debounce(async (payload: RemoteDoc) => {
        if (!householdId) return;
        const ref = householdStateDocRef(householdId, "spenders");
        const safe: RemoteDoc = {
          map: payload.map ?? {},
          singleUser: !!payload.singleUser,
          setupComplete: !!payload.setupComplete,
        };
        await setWithRev(ref, safe);
      }, 400),
    [householdId]
  );

  useEffect(() => {
    if (!localHydratedRef.current) return;
    const flags: Flags = { singleUser, setupComplete };
    saveLocal(map, flags);
    // Only push to Firestore after initial remote snapshot has arrived AND user made a local edit
    if (householdId && remoteLoadedRef.current && dirtyRef.current) {
      dirtyRef.current = false;
      saveRemote({ map, singleUser, setupComplete });
    }
  }, [householdId, map, singleUser, setupComplete, saveRemote]);

  // Use canon on set
  const setSpender = useCallback((last4: string, name: string) => {
    const key = canonLast4(last4);
    if (!key) return;
    dirtyRef.current = true;
    setMap((prev) => ({ ...prev, [key]: (name || "").trim() || "Joint" }));
  }, []);

  const removeSpender = useCallback((last4: string) => {
    const key = canonLast4(last4);
    if (!key) return;
    dirtyRef.current = true;
    setMap((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const setAll = useCallback((next: React.SetStateAction<SpenderMap>) => {
    dirtyRef.current = true;
    setMap(next);
  }, []);

  const setSingleUser = useCallback((v: boolean) => {
    dirtyRef.current = true;
    _setSingleUser(!!v);
  }, []);

  const confirmSetup = useCallback(() => {
    dirtyRef.current = true;
    _setSetupComplete(true);
  }, []);

  // Optional helper if you want to look up safely from any component
  const getNameFor = useCallback(
    (last4: string | number) => map[canonLast4(last4)] || "",
    [map]
  );

  return {
    map,
    singleUser,
    setupComplete,
    ready,
    setSpender,
    removeSpender,
    setAll,
    setSingleUser,
    confirmSetup,
    getNameFor, // optional
  };
}
