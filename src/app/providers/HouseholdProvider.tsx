// src/app/providers/HouseholdProvider.tsx
"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/app/providers/AuthProvider";
import {
  createHouseholdInvite,
  ensureUserHousehold,
  listMyHouseholdInvites,
  redeemHouseholdInvite,
  renameHousehold,
  revokeHouseholdInvite,
  subscribeHousehold,
  type HouseholdDoc,
  type HouseholdInvite,
  type HouseholdMember,
} from "@/lib/household";
import {
  hasLocalDataForMigration,
  migrateLocalStorageToHousehold,
  startHouseholdSync,
  stopHouseholdSync,
  type SyncStatus,
} from "@/lib/householdSync";

type HouseholdCtx = {
  household: HouseholdDoc | null;
  householdId: string | null;
  members: HouseholdMember[];
  isOwner: boolean;
  loading: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  cloudStatementsCount: number | null;
  localMigrationAvailable: boolean;
  localStatementCount: number;
  migrating: boolean;
  migrateLocalToCloud: () => Promise<{ statementsUploaded: number }>;
  rename: (name: string) => Promise<void>;
  createInvite: (ttlDays?: number) => Promise<HouseholdInvite>;
  listInvites: () => Promise<HouseholdInvite[]>;
  revokeInvite: (code: string) => Promise<void>;
  acceptInvite: (code: string) => Promise<{
    householdId: string;
    householdName: string;
    alreadyMember: boolean;
  }>;
  switchToHousehold: (householdId: string) => void;
};

const Ctx = React.createContext<HouseholdCtx | null>(null);

export function HouseholdProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const pathname = usePathname();
  const isInviteRoute = pathname?.startsWith("/invite/") ?? false;
  const isDemoRoute = pathname?.startsWith("/demo") ?? false;

  const [householdId, setHouseholdId] = React.useState<string | null>(null);
  const [household, setHousehold] = React.useState<HouseholdDoc | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = React.useState<number | null>(null);
  const [cloudStatementsCount, setCloudStatementsCount] = React.useState<
    number | null
  >(null);
  const [migrating, setMigrating] = React.useState(false);

  // Resolve or auto-create user's household when signed in
  // (Skip auto-creating a blank household while user is on /invite/[code] about to join an existing one)
  React.useEffect(() => {
    if (authLoading) return;
    if (!user) {
      stopHouseholdSync();
      setHouseholdId(null);
      setHousehold(null);
      setSyncStatus("idle");
      setCloudStatementsCount(null);
      setLoading(false);
      return;
    }

    if (isInviteRoute) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    ensureUserHousehold(user)
      .then((hid) => {
        if (!cancelled) setHouseholdId(hid);
      })
      .catch((err) => {
        console.error("[HouseholdProvider] ensureUserHousehold failed", err);
        if (!cancelled) setSyncStatus("error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, authLoading, isInviteRoute]);

  // Subscribe to household doc & start Firestore cloud sync
  React.useEffect(() => {
    if (!user || !householdId || isDemoRoute) {
      if (!user) stopHouseholdSync();
      return;
    }

    const unsubHousehold = subscribeHousehold(householdId, (doc) => {
      setHousehold(doc);
    });

    const unsubSync = startHouseholdSync(householdId, {
      onStatus: setSyncStatus,
      onLastSynced: setLastSyncedAt,
      onCloudStatementsCount: setCloudStatementsCount,
    });

    return () => {
      unsubHousehold();
      unsubSync();
    };
  }, [user, householdId, isDemoRoute]);

  const members = React.useMemo<HouseholdMember[]>(() => {
    if (!household) return [];
    return Object.entries(household.members || {})
      .map(([uid, m]) => ({
        uid,
        email: m?.email ?? null,
        displayName: m?.displayName ?? null,
        role: m?.role === "owner" ? ("owner" as const) : ("member" as const),
        joinedAt: m?.joinedAt ?? null,
      }))
      .sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : 0));
  }, [household]);

  const isOwner = !!user && !!household && household.ownerUid === user.uid;

  const localInfo = React.useMemo(() => {
    if (typeof window === "undefined" || !user || !householdId) {
      return { statementCount: 0, hasAny: false };
    }
    return hasLocalDataForMigration();
  }, [user, householdId, cloudStatementsCount, lastSyncedAt]);

  const localMigrationAvailable =
    !!user &&
    !!householdId &&
    cloudStatementsCount === 0 &&
    localInfo.hasAny &&
    !isDemoRoute;

  const migrateLocalToCloud = React.useCallback(async () => {
    if (!householdId) throw new Error("No active household.");
    setMigrating(true);
    try {
      const res = await migrateLocalStorageToHousehold(householdId);
      setCloudStatementsCount(res.statementsUploaded);
      setLastSyncedAt(Date.now());
      return res;
    } finally {
      setMigrating(false);
    }
  }, [householdId]);

  const rename = React.useCallback(
    async (name: string) => {
      if (!householdId) return;
      await renameHousehold(householdId, name);
    },
    [householdId]
  );

  const createInvite = React.useCallback(
    async (ttlDays?: number) => {
      if (!user || !householdId) {
        throw new Error("Sign in to create an invite link.");
      }
      return createHouseholdInvite({
        householdId,
        householdName: household?.name || "My Household",
        user,
        ttlDays,
      });
    },
    [user, householdId, household?.name]
  );

  const listInvites = React.useCallback(async () => {
    if (!user || !householdId) return [];
    return listMyHouseholdInvites(user.uid, householdId);
  }, [user, householdId]);

  const revokeInvite = React.useCallback(async (code: string) => {
    await revokeHouseholdInvite(code);
  }, []);

  const acceptInvite = React.useCallback(
    async (code: string) => {
      if (!user) throw new Error("Please sign in first to accept this invite.");
      const res = await redeemHouseholdInvite(code, user);
      setHouseholdId(res.householdId);
      return res;
    },
    [user]
  );

  const switchToHousehold = React.useCallback((hid: string) => {
    setHouseholdId(hid);
  }, []);

  const value = React.useMemo<HouseholdCtx>(
    () => ({
      household,
      householdId,
      members,
      isOwner,
      loading: authLoading || loading,
      syncStatus,
      lastSyncedAt,
      cloudStatementsCount,
      localMigrationAvailable,
      localStatementCount: localInfo.statementCount,
      migrating,
      migrateLocalToCloud,
      rename,
      createInvite,
      listInvites,
      revokeInvite,
      acceptInvite,
      switchToHousehold,
    }),
    [
      household,
      householdId,
      members,
      isOwner,
      authLoading,
      loading,
      syncStatus,
      lastSyncedAt,
      cloudStatementsCount,
      localMigrationAvailable,
      localInfo.statementCount,
      migrating,
      migrateLocalToCloud,
      rename,
      createInvite,
      listInvites,
      revokeInvite,
      acceptInvite,
      switchToHousehold,
    ]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useHousehold() {
  const ctx = React.useContext(Ctx);
  if (!ctx) {
    throw new Error("useHousehold must be used within <HouseholdProvider>");
  }
  return ctx;
}

export function useHouseholdId(): string | null {
  return useHousehold().householdId;
}
