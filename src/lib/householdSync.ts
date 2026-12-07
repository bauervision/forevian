// src/lib/householdSync.ts
"use client";

import {
  deleteDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import {
  householdStateDocRef,
  householdStatementDocRef,
  householdStatementsColRef,
} from "@/lib/household";
import type { StatementSnapshot } from "@/lib/statements";
import type { Category } from "@/app/providers/CategoriesProvider";
import type { CategoryRule } from "@/lib/categoryRules";
import type { CatOverrideMap } from "@/lib/overrides";
import type { AliasRule } from "@/lib/aliases";
import type { PolarityRule } from "@/lib/polarityRules";

export const CLOUD_SYNC_EVENT = "forevian:cloud-sync";

export type CloudSyncArea =
  | "statements"
  | "categories"
  | "categoryRules"
  | "overrides"
  | "aliases"
  | "polarityRules"
  | "budgetPrefs"
  | "burnPrefs"
  | "all";

export type SyncStatus = "idle" | "connecting" | "synced" | "error";

const REAL_STMTS_KEY = "real::stmts.v2";
const REAL_CUR_KEY = "real::stmts.currentId";
const LS_CATEGORIES = "categories.v3";
const LS_CAT_RULES = "reconciler.catRules.v1";
const LS_OVERRIDES = "txCategoryOverrides.v1";
const LS_ALIASES = "reconciler.aliases.v1";
const LS_MERCHANT_ALIASES = "merchant.aliases.v1";
const LS_POLARITY_RULES = "forevian.polarityRules.v1";
const BUDGET_PREFIX = "ui.budget.";
const BURN_PREFIXES = [
  "forevian.burnExclusions.v1::",
  "forevian.burnExcludedCats.v1::",
  "forevian.burnTargetDaily.v1::",
];

function isDemoPath(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.pathname.startsWith("/demo");
}

function dispatchSync(area: CloudSyncArea) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(CLOUD_SYNC_EVENT, { detail: { area, ts: Date.now() } })
  );
}

/** Recursively strip `undefined` values because Firestore rejects them. */
function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((v) => stripUndefined(v)) as unknown as T;
  }
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return val;
}

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function readLocalPrefMap(prefixes: string[]): Record<string, string> {
  if (typeof window === "undefined") return {};
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (prefixes.some((p) => k.startsWith(p))) {
        const v = localStorage.getItem(k);
        if (v !== null) out[k] = v;
      }
    }
  } catch {}
  return out;
}

function applyLocalPrefMap(
  prefixes: string[],
  prefs: Record<string, string>
): boolean {
  if (typeof window === "undefined") return false;
  let changed = false;
  try {
    const existingKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && prefixes.some((p) => k.startsWith(p))) existingKeys.push(k);
    }
    for (const k of existingKeys) {
      if (!(k in prefs)) {
        localStorage.removeItem(k);
        changed = true;
      }
    }
    for (const [k, v] of Object.entries(prefs)) {
      if (!prefixes.some((p) => k.startsWith(p))) continue;
      if (localStorage.getItem(k) !== v) {
        localStorage.setItem(k, v);
        changed = true;
      }
    }
  } catch {}
  return changed;
}

/* --------------------- active household sync state ---------------------- */

let activeHouseholdId: string | null = null;
let initialHydrated = false;
let applyingRemote = false;
let unsubs: Unsubscribe[] = [];

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingWriteVersions = new Map<string, number>();
const deferredPushes = new Map<string, () => void>();

function hasPendingLocalWrite(key: string): boolean {
  return (
    timers.has(key) || pendingWriteVersions.has(key) || deferredPushes.has(key)
  );
}

function scheduleWrite(key: string, fn: () => Promise<void>, wait = 350) {
  const prev = timers.get(key);
  if (prev) clearTimeout(prev);
  const ver = (pendingWriteVersions.get(key) ?? 0) + 1;
  pendingWriteVersions.set(key, ver);
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      fn()
        .catch((err) => {
          console.error(`[householdSync write:${key}]`, err);
        })
        .finally(() => {
          if (pendingWriteVersions.get(key) === ver) {
            pendingWriteVersions.delete(key);
          }
        });
    }, wait)
  );
}

function canPushNow(): boolean {
  return (
    typeof window !== "undefined" &&
    !!activeHouseholdId &&
    initialHydrated &&
    !applyingRemote &&
    !isDemoPath()
  );
}

function enqueueOrPush(key: string, runner: () => void) {
  if (typeof window === "undefined" || applyingRemote || isDemoPath()) return;
  if (!activeHouseholdId) return;
  if (!initialHydrated) {
    deferredPushes.set(key, runner);
    return;
  }
  runner();
}

export function getActiveHouseholdId(): string | null {
  return activeHouseholdId;
}

export function isApplyingRemoteSync(): boolean {
  return applyingRemote;
}

export function hasLocalDataForMigration(): {
  statementCount: number;
  hasAny: boolean;
} {
  if (typeof window === "undefined") {
    return { statementCount: 0, hasAny: false };
  }
  const idx = readLocalJson<Record<string, StatementSnapshot>>(
    REAL_STMTS_KEY,
    {}
  );
  const statementCount = Object.values(idx).filter(
    (s) =>
      (Array.isArray(s?.cachedTx) && s.cachedTx.length > 0) ||
      (Array.isArray(s?.pagesRaw) && s.pagesRaw.length > 0)
  ).length;
  const overrides = readLocalJson<CatOverrideMap>(LS_OVERRIDES, {});
  const catRules = readLocalJson<CategoryRule[]>(LS_CAT_RULES, []);
  const hasAny =
    statementCount > 0 ||
    Object.keys(overrides).length > 0 ||
    catRules.length > 0;
  return { statementCount, hasAny };
}

/**
 * Starts real-time Firestore listeners for the given household.
 * Hydrates localStorage mirror from Firestore (source of truth) without echoing back.
 * Returns whether the household cloud is currently empty while local browser has data
 * (so UI can offer one-click local-to-cloud migration without silently wiping either side).
 */
export function startHouseholdSync(
  householdId: string,
  callbacks?: {
    onStatus?: (status: SyncStatus) => void;
    onLastSynced?: (ts: number) => void;
    onCloudStatementsCount?: (count: number) => void;
  }
): () => void {
  stopHouseholdSync();
  activeHouseholdId = householdId;
  initialHydrated = false;
  callbacks?.onStatus?.("connecting");

  const markSynced = () => {
    callbacks?.onStatus?.("synced");
    callbacks?.onLastSynced?.(Date.now());
  };

  // 1) Statements collection listener
  const stmtsUnsub = onSnapshot(
    householdStatementsColRef(householdId),
    (snap) => {
      const remoteMap: Record<string, StatementSnapshot> = {};
      snap.forEach((docSnap) => {
        const d = docSnap.data() as StatementSnapshot;
        if (d && d.id) {
          remoteMap[d.id] = d;
        }
      });

      const remoteCount = Object.keys(remoteMap).length;
      callbacks?.onCloudStatementsCount?.(remoteCount);

      // Protect local unsynced statements if cloud has 0 statements on first connect
      const localIdx = readLocalJson<Record<string, StatementSnapshot>>(
        REAL_STMTS_KEY,
        {}
      );
      const localCount = Object.values(localIdx).filter(
        (s) =>
          (Array.isArray(s?.cachedTx) && s.cachedTx.length > 0) ||
          (Array.isArray(s?.pagesRaw) && s.pagesRaw.length > 0)
      ).length;

      const preserveLocalForMigration =
        !initialHydrated && remoteCount === 0 && localCount > 0;

      if (!preserveLocalForMigration) {
        // Merge remote statements while preserving any local statements that have
        // pending/in-flight outbound writes so an older server ack never rolls back edits.
        const mergedMap: Record<string, StatementSnapshot> = { ...remoteMap };
        for (const [id, localSnap] of Object.entries(localIdx)) {
          if (hasPendingLocalWrite(`stmt-del:${id}`)) {
            delete mergedMap[id];
          } else if (hasPendingLocalWrite(`stmt:${id}`)) {
            mergedMap[id] = localSnap;
          }
        }

        applyingRemote = true;
        try {
          const nextRaw = JSON.stringify(mergedMap);
          const prevRaw = localStorage.getItem(REAL_STMTS_KEY);
          if (prevRaw !== nextRaw) {
            localStorage.setItem(REAL_STMTS_KEY, nextRaw);
            // Ensure currentId points to a valid statement if current is missing
            const cur = localStorage.getItem(REAL_CUR_KEY) || "";
            if (!cur || !mergedMap[cur]) {
              const latest = Object.values(mergedMap).sort(
                (a, b) => b.stmtYear - a.stmtYear || b.stmtMonth - a.stmtMonth
              )[0];
              localStorage.setItem(REAL_CUR_KEY, latest?.id ?? "");
            }
            dispatchSync("statements");
          }
        } catch {
        } finally {
          applyingRemote = false;
        }
      }

      const wasHydrated = initialHydrated;
      initialHydrated = true;
      if (!wasHydrated && !preserveLocalForMigration && deferredPushes.size) {
        const queued = Array.from(deferredPushes.values());
        deferredPushes.clear();
        for (const run of queued) run();
      }
      markSynced();
    },
    (err) => {
      console.error("[householdSync statements error]", err);
      callbacks?.onStatus?.("error");
    }
  );
  unsubs.push(stmtsUnsub);

  // 2) Helper for household state docs
  const watchStateDoc = <T extends Record<string, unknown>>(
    stateKey: string,
    area: CloudSyncArea,
    applyFn: (data: T) => boolean
  ) => {
    const u = onSnapshot(
      householdStateDocRef(householdId, stateKey),
      (snap) => {
        if (!snap.exists()) return;
        // Do not overwrite local state while a newer local write for this key is still in flight
        if (hasPendingLocalWrite(stateKey)) return;
        const data = snap.data() as T;
        applyingRemote = true;
        let changed = false;
        try {
          changed = applyFn(data);
        } catch (err) {
          console.error(`[householdSync apply:${stateKey}]`, err);
        } finally {
          applyingRemote = false;
        }
        if (changed) {
          dispatchSync(area);
        }
        markSynced();
      },
      (err) => {
        console.error(`[householdSync state:${stateKey} error]`, err);
      }
    );
    unsubs.push(u);
  };

  watchStateDoc<{ categories?: Category[] }>(
    "categories",
    "categories",
    (data) => {
      if (!Array.isArray(data.categories)) return false;
      const nextRaw = JSON.stringify(data.categories);
      if (localStorage.getItem(LS_CATEGORIES) === nextRaw) return false;
      localStorage.setItem(LS_CATEGORIES, nextRaw);
      return true;
    }
  );

  watchStateDoc<{ rules?: CategoryRule[] }>(
    "categoryRules",
    "categoryRules",
    (data) => {
      if (!Array.isArray(data.rules)) return false;
      const nextRaw = JSON.stringify(data.rules);
      if (localStorage.getItem(LS_CAT_RULES) === nextRaw) return false;
      localStorage.setItem(LS_CAT_RULES, nextRaw);
      return true;
    }
  );

  watchStateDoc<{ map?: CatOverrideMap }>("overrides", "overrides", (data) => {
    if (!data.map || typeof data.map !== "object") return false;
    const nextRaw = JSON.stringify(data.map);
    if (localStorage.getItem(LS_OVERRIDES) === nextRaw) return false;
    localStorage.setItem(LS_OVERRIDES, nextRaw);
    return true;
  });

  watchStateDoc<{ rules?: AliasRule[]; merchantRules?: unknown[] }>(
    "aliases",
    "aliases",
    (data) => {
      let changed = false;
      if (Array.isArray(data.rules)) {
        const nextRaw = JSON.stringify(data.rules);
        if (localStorage.getItem(LS_ALIASES) !== nextRaw) {
          localStorage.setItem(LS_ALIASES, nextRaw);
          changed = true;
        }
      }
      if (Array.isArray(data.merchantRules)) {
        const nextM = JSON.stringify(data.merchantRules);
        if (localStorage.getItem(LS_MERCHANT_ALIASES) !== nextM) {
          localStorage.setItem(LS_MERCHANT_ALIASES, nextM);
          changed = true;
        }
      }
      return changed;
    }
  );

  watchStateDoc<{ map?: Record<string, PolarityRule[]> }>(
    "polarityRules",
    "polarityRules",
    (data) => {
      if (!data.map || typeof data.map !== "object") return false;
      const nextRaw = JSON.stringify(data.map);
      if (localStorage.getItem(LS_POLARITY_RULES) === nextRaw) return false;
      localStorage.setItem(LS_POLARITY_RULES, nextRaw);
      return true;
    }
  );

  watchStateDoc<{ prefs?: Record<string, string> }>(
    "budgetPrefs",
    "budgetPrefs",
    (data) => {
      if (!data.prefs || typeof data.prefs !== "object") return false;
      return applyLocalPrefMap([BUDGET_PREFIX], data.prefs);
    }
  );

  watchStateDoc<{ prefs?: Record<string, string> }>(
    "burnPrefs",
    "burnPrefs",
    (data) => {
      if (!data.prefs || typeof data.prefs !== "object") return false;
      return applyLocalPrefMap(BURN_PREFIXES, data.prefs);
    }
  );

  return () => stopHouseholdSync();
}

export function stopHouseholdSync() {
  for (const u of unsubs) {
    try {
      u();
    } catch {}
  }
  unsubs = [];
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  pendingWriteVersions.clear();
  deferredPushes.clear();
  activeHouseholdId = null;
  initialHydrated = false;
}

/* --------------------- outbound cloud push helpers ---------------------- */

export function pushStatementToCloud(s: StatementSnapshot) {
  if (!s?.id) return;
  enqueueOrPush(`stmt:${s.id}`, () => {
    if (!canPushNow() || !activeHouseholdId) return;
    const hid = activeHouseholdId;
    const payload = stripUndefined({
      ...s,
      updatedAt: serverTimestamp(),
    });
    scheduleWrite(`stmt:${s.id}`, async () => {
      await setDoc(householdStatementDocRef(hid, s.id), payload, {
        merge: true,
      });
    });
  });
}

export function deleteStatementFromCloud(statementId: string) {
  if (!statementId) return;
  enqueueOrPush(`stmt-del:${statementId}`, () => {
    if (!canPushNow() || !activeHouseholdId) return;
    const hid = activeHouseholdId;
    scheduleWrite(`stmt-del:${statementId}`, async () => {
      await deleteDoc(householdStatementDocRef(hid, statementId));
    });
  });
}

export function pushCategoriesToCloud(categories: Category[]) {
  enqueueOrPush("categories", () => {
    if (!canPushNow() || !activeHouseholdId) return;
    const hid = activeHouseholdId;
    const payload = stripUndefined({
      categories,
      updatedAt: serverTimestamp(),
    });
    scheduleWrite("categories", async () => {
      await setDoc(householdStateDocRef(hid, "categories"), payload, {
        merge: true,
      });
    });
  });
}

export function pushCategoryRulesToCloud(rules: CategoryRule[]) {
  enqueueOrPush("categoryRules", () => {
    if (!canPushNow() || !activeHouseholdId) return;
    const hid = activeHouseholdId;
    const payload = stripUndefined({
      rules,
      updatedAt: serverTimestamp(),
    });
    scheduleWrite("categoryRules", async () => {
      await setDoc(householdStateDocRef(hid, "categoryRules"), payload, {
        merge: true,
      });
    });
  });
}

export function pushOverridesToCloud(map: CatOverrideMap) {
  enqueueOrPush("overrides", () => {
    if (!canPushNow() || !activeHouseholdId) return;
    const hid = activeHouseholdId;
    const payload = stripUndefined({
      map,
      updatedAt: serverTimestamp(),
    });
    scheduleWrite("overrides", async () => {
      await setDoc(householdStateDocRef(hid, "overrides"), payload, {
        merge: true,
      });
    });
  });
}

export function pushAliasesToCloud(rules: AliasRule[]) {
  if (!canPushNow() || !activeHouseholdId) return;
  const hid = activeHouseholdId;
  const payload = stripUndefined({
    rules,
    updatedAt: serverTimestamp(),
  });
  scheduleWrite("aliases", async () => {
    await setDoc(householdStateDocRef(hid, "aliases"), payload, {
      merge: true,
    });
  });
}

export function pushMerchantAliasesToCloud(merchantRules: unknown[]) {
  if (!canPushNow() || !activeHouseholdId) return;
  const hid = activeHouseholdId;
  const payload = stripUndefined({
    merchantRules,
    updatedAt: serverTimestamp(),
  });
  scheduleWrite("merchantAliases", async () => {
    await setDoc(householdStateDocRef(hid, "aliases"), payload, {
      merge: true,
    });
  });
}

export function pushPolarityRulesToCloud(map: Record<string, PolarityRule[]>) {
  if (!canPushNow() || !activeHouseholdId) return;
  const hid = activeHouseholdId;
  const payload = stripUndefined({
    map,
    updatedAt: serverTimestamp(),
  });
  scheduleWrite("polarityRules", async () => {
    await setDoc(householdStateDocRef(hid, "polarityRules"), payload, {
      merge: true,
    });
  });
}

export function pushBudgetPrefsToCloud() {
  if (!canPushNow() || !activeHouseholdId) return;
  const hid = activeHouseholdId;
  const prefs = readLocalPrefMap([BUDGET_PREFIX]);
  scheduleWrite("budgetPrefs", async () => {
    await setDoc(
      householdStateDocRef(hid, "budgetPrefs"),
      { prefs, updatedAt: serverTimestamp() },
      { merge: true }
    );
  });
}

export function pushBurnPrefsToCloud() {
  if (!canPushNow() || !activeHouseholdId) return;
  const hid = activeHouseholdId;
  const prefs = readLocalPrefMap(BURN_PREFIXES);
  scheduleWrite("burnPrefs", async () => {
    await setDoc(
      householdStateDocRef(hid, "burnPrefs"),
      { prefs, updatedAt: serverTimestamp() },
      { merge: true }
    );
  });
}

/**
 * One-click migration: uploads all current browser localStorage statements, categories,
 * rules, overrides, aliases, polarity rules, budget prefs, and burn prefs into the
 * active Firestore household.
 */
export async function migrateLocalStorageToHousehold(
  householdId: string
): Promise<{ statementsUploaded: number }> {
  if (typeof window === "undefined") return { statementsUploaded: 0 };

  const idx = readLocalJson<Record<string, StatementSnapshot>>(
    REAL_STMTS_KEY,
    {}
  );
  let statementsUploaded = 0;
  for (const s of Object.values(idx)) {
    if (!s?.id) continue;
    await setDoc(
      householdStatementDocRef(householdId, s.id),
      stripUndefined({ ...s, updatedAt: serverTimestamp() }),
      { merge: true }
    );
    statementsUploaded++;
  }

  const categories = readLocalJson<Category[]>(LS_CATEGORIES, []);
  if (categories.length) {
    await setDoc(
      householdStateDocRef(householdId, "categories"),
      stripUndefined({ categories, updatedAt: serverTimestamp() }),
      { merge: true }
    );
  }

  const catRules = readLocalJson<CategoryRule[]>(LS_CAT_RULES, []);
  if (catRules.length) {
    await setDoc(
      householdStateDocRef(householdId, "categoryRules"),
      stripUndefined({ rules: catRules, updatedAt: serverTimestamp() }),
      { merge: true }
    );
  }

  const overrides = readLocalJson<CatOverrideMap>(LS_OVERRIDES, {});
  if (Object.keys(overrides).length) {
    await setDoc(
      householdStateDocRef(householdId, "overrides"),
      stripUndefined({ map: overrides, updatedAt: serverTimestamp() }),
      { merge: true }
    );
  }

  const aliases = readLocalJson<AliasRule[]>(LS_ALIASES, []);
  const merchantRules = readLocalJson<unknown[]>(LS_MERCHANT_ALIASES, []);
  if (aliases.length || merchantRules.length) {
    await setDoc(
      householdStateDocRef(householdId, "aliases"),
      stripUndefined({
        rules: aliases,
        merchantRules,
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
  }

  const polarityMap = readLocalJson<Record<string, PolarityRule[]>>(
    LS_POLARITY_RULES,
    {}
  );
  if (Object.keys(polarityMap).length) {
    await setDoc(
      householdStateDocRef(householdId, "polarityRules"),
      stripUndefined({ map: polarityMap, updatedAt: serverTimestamp() }),
      { merge: true }
    );
  }

  const budgetPrefs = readLocalPrefMap([BUDGET_PREFIX]);
  if (Object.keys(budgetPrefs).length) {
    await setDoc(
      householdStateDocRef(householdId, "budgetPrefs"),
      { prefs: budgetPrefs, updatedAt: serverTimestamp() },
      { merge: true }
    );
  }

  const burnPrefs = readLocalPrefMap(BURN_PREFIXES);
  if (Object.keys(burnPrefs).length) {
    await setDoc(
      householdStateDocRef(householdId, "burnPrefs"),
      { prefs: burnPrefs, updatedAt: serverTimestamp() },
      { merge: true }
    );
  }

  // Verify count from cloud
  const verifySnap = await getDocs(householdStatementsColRef(householdId));
  return { statementsUploaded: Math.max(statementsUploaded, verifySnap.size) };
}
