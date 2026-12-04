// src/lib/household.ts
"use client";

import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { db } from "@/lib/firebase";

export type HouseholdMember = {
  uid: string;
  email: string | null;
  displayName: string | null;
  role: "owner" | "member";
  joinedAt?: Timestamp | null;
};

export type HouseholdDoc = {
  id: string;
  name: string;
  ownerUid: string;
  memberUids: string[];
  members: Record<string, Omit<HouseholdMember, "uid">>;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
};

export type HouseholdInvite = {
  code: string;
  householdId: string;
  householdName: string;
  createdByUid: string;
  createdByName: string | null;
  createdByEmail: string | null;
  status: "active" | "redeemed" | "revoked";
  expiresAt: Timestamp;
  createdAt?: Timestamp | null;
  redeemedByUid?: string | null;
  redeemedAt?: Timestamp | null;
};

export const INVITE_TTL_DAYS = 7;

export function householdDocRef(householdId: string) {
  return doc(db, "households", householdId);
}

export function householdStateDocRef(householdId: string, stateKey: string) {
  return doc(db, "households", householdId, "state", stateKey);
}

export function householdStatementDocRef(
  householdId: string,
  statementId: string
) {
  return doc(db, "households", householdId, "statements", statementId);
}

export function householdStatementsColRef(householdId: string) {
  return collection(db, "households", householdId, "statements");
}

function generateSecureCode(bytes = 18): string {
  const buf = new Uint8Array(bytes);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  let binary = "";
  for (let i = 0; i < buf.length; i++) {
    binary += String.fromCharCode(buf[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function defaultHouseholdName(user: User): string {
  const raw = (user.displayName || "").trim();
  if (raw) {
    const parts = raw.split(/\s+/);
    const last = parts[parts.length - 1];
    if (last && last.length >= 2) return `${last} Household`;
    return `${raw}'s Household`;
  }
  return "My Household";
}

/**
 * Ensures the signed-in user has an active household pointer (`users/{uid}.activeHouseholdId`).
 * If none exists yet, creates a new household owned by this user and migrates any legacy
 * `users/{uid}/settings/*` docs into `households/{hid}/state/*`.
 */
export async function ensureUserHousehold(user: User): Promise<string> {
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef);
  const existingHid =
    userSnap.exists() && typeof userSnap.data()?.activeHouseholdId === "string"
      ? (userSnap.data().activeHouseholdId as string).trim()
      : "";

  if (existingHid) {
    // Verify the household still exists and user is a member
    try {
      const hSnap = await getDoc(householdDocRef(existingHid));
      if (
        hSnap.exists() &&
        Array.isArray(hSnap.data()?.memberUids) &&
        (hSnap.data().memberUids as string[]).includes(user.uid)
      ) {
        return existingHid;
      }
    } catch {
      // Fall through to create a fresh household if pointer is stale
    }
  }

  const newId = `hh_${generateSecureCode(12)}`;
  const hRef = householdDocRef(newId);

  await setDoc(hRef, {
    name: defaultHouseholdName(user),
    ownerUid: user.uid,
    memberUids: [user.uid],
    members: {
      [user.uid]: {
        email: user.email ?? null,
        displayName: user.displayName ?? null,
        role: "owner",
        joinedAt: serverTimestamp(),
      },
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(
    userRef,
    {
      activeHouseholdId: newId,
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Best-effort one-time migration of legacy per-user settings docs into the new household
  await migrateLegacyUserSettingsToHousehold(user.uid, newId);

  return newId;
}

async function migrateLegacyUserSettingsToHousehold(
  uid: string,
  householdId: string
): Promise<void> {
  const keys = ["spenders", "importProfile", "brandRules"] as const;
  for (const key of keys) {
    try {
      const legacyRef = doc(db, "users", uid, "settings", key);
      const legacySnap = await getDoc(legacyRef);
      if (!legacySnap.exists()) continue;
      const targetRef = householdStateDocRef(householdId, key);
      const targetSnap = await getDoc(targetRef);
      if (targetSnap.exists()) continue;
      await setDoc(
        targetRef,
        {
          ...legacySnap.data(),
          migratedFromUid: uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Non-fatal: legacy doc may not exist
    }
  }
}

export function subscribeHousehold(
  householdId: string,
  onChange: (h: HouseholdDoc | null) => void
): Unsubscribe {
  return onSnapshot(
    householdDocRef(householdId),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const d = snap.data();
      onChange({
        id: snap.id,
        name: typeof d.name === "string" ? d.name : "My Household",
        ownerUid: String(d.ownerUid ?? ""),
        memberUids: Array.isArray(d.memberUids)
          ? (d.memberUids as string[])
          : [],
        members:
          d.members && typeof d.members === "object"
            ? (d.members as HouseholdDoc["members"])
            : {},
        createdAt: d.createdAt ?? null,
        updatedAt: d.updatedAt ?? null,
      });
    },
    (err) => {
      console.error("[household subscribe error]", err);
    }
  );
}

export async function renameHousehold(
  householdId: string,
  name: string
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  await updateDoc(householdDocRef(householdId), {
    name: trimmed,
    updatedAt: serverTimestamp(),
  });
}

export async function createHouseholdInvite(params: {
  householdId: string;
  householdName: string;
  user: User;
  ttlDays?: number;
}): Promise<HouseholdInvite> {
  const ttl = Math.min(14, Math.max(1, params.ttlDays ?? INVITE_TTL_DAYS));
  const code = generateSecureCode(18);
  const expiresAt = Timestamp.fromDate(
    new Date(Date.now() + ttl * 24 * 60 * 60 * 1000)
  );
  const inviteRef = doc(db, "householdInvites", code);
  const payload = {
    code,
    householdId: params.householdId,
    householdName: params.householdName,
    createdByUid: params.user.uid,
    createdByName: params.user.displayName ?? null,
    createdByEmail: params.user.email ?? null,
    status: "active" as const,
    expiresAt,
    createdAt: serverTimestamp(),
  };
  await setDoc(inviteRef, payload);
  return {
    ...payload,
    createdAt: null,
  };
}

export async function listMyHouseholdInvites(
  uid: string,
  householdId: string
): Promise<HouseholdInvite[]> {
  const q = query(
    collection(db, "householdInvites"),
    where("createdByUid", "==", uid)
  );
  const snap = await getDocs(q);
  const out: HouseholdInvite[] = [];
  snap.forEach((d) => {
    const data = d.data();
    if (data.householdId !== householdId) return;
    out.push({
      code: d.id,
      householdId: String(data.householdId),
      householdName: String(data.householdName ?? "Household"),
      createdByUid: String(data.createdByUid ?? ""),
      createdByName: data.createdByName ?? null,
      createdByEmail: data.createdByEmail ?? null,
      status:
        data.status === "redeemed" || data.status === "revoked"
          ? data.status
          : "active",
      expiresAt: data.expiresAt as Timestamp,
      createdAt: data.createdAt ?? null,
      redeemedByUid: data.redeemedByUid ?? null,
      redeemedAt: data.redeemedAt ?? null,
    });
  });
  return out.sort(
    (a, b) =>
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
  );
}

export async function revokeHouseholdInvite(code: string): Promise<void> {
  await updateDoc(doc(db, "householdInvites", code), {
    status: "revoked",
  });
}

export async function getHouseholdInvite(
  code: string
): Promise<HouseholdInvite | null> {
  const clean = (code || "").trim();
  if (!clean) return null;
  const snap = await getDoc(doc(db, "householdInvites", clean));
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    code: snap.id,
    householdId: String(data.householdId ?? ""),
    householdName: String(data.householdName ?? "Household"),
    createdByUid: String(data.createdByUid ?? ""),
    createdByName: data.createdByName ?? null,
    createdByEmail: data.createdByEmail ?? null,
    status:
      data.status === "redeemed" || data.status === "revoked"
        ? data.status
        : "active",
    expiresAt: data.expiresAt as Timestamp,
    createdAt: data.createdAt ?? null,
    redeemedByUid: data.redeemedByUid ?? null,
    redeemedAt: data.redeemedAt ?? null,
  };
}

export async function redeemHouseholdInvite(
  code: string,
  user: User
): Promise<{
  householdId: string;
  householdName: string;
  alreadyMember: boolean;
}> {
  const clean = (code || "").trim();
  if (!clean) throw new Error("Invalid invite link.");

  const inviteRef = doc(db, "householdInvites", clean);
  const userRef = doc(db, "users", user.uid);

  // Quick pre-check: read invite to know target householdId
  const preInviteSnap = await getDoc(inviteRef);
  if (!preInviteSnap.exists()) {
    throw new Error("This invite link does not exist.");
  }
  const preInv = preInviteSnap.data();
  const targetHouseholdId = String(preInv.householdId ?? "");
  const targetHouseholdName = String(preInv.householdName ?? "Household");
  if (!targetHouseholdId) {
    throw new Error("This invite link is malformed.");
  }

  // If user is ALREADY a member, reading the household doc succeeds (non-members get permission-denied).
  try {
    const existingHouse = await getDoc(householdDocRef(targetHouseholdId));
    if (
      existingHouse.exists() &&
      Array.isArray(existingHouse.data()?.memberUids) &&
      (existingHouse.data().memberUids as string[]).includes(user.uid)
    ) {
      await setDoc(
        userRef,
        {
          activeHouseholdId: targetHouseholdId,
          email: user.email ?? null,
          displayName: user.displayName ?? null,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      return {
        householdId: targetHouseholdId,
        householdName: targetHouseholdName,
        alreadyMember: true,
      };
    }
  } catch {
    // Expected for non-members; proceed to atomic invite redemption transaction
  }

  const result = await runTransaction(db, async (tx) => {
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists()) {
      throw new Error("This invite link does not exist.");
    }
    const inv = inviteSnap.data();
    const householdId = String(inv.householdId ?? "");
    const householdName = String(inv.householdName ?? "Household");

    if (!householdId) {
      throw new Error("This invite link is malformed.");
    }

    const expiresAt = inv.expiresAt as Timestamp | undefined;
    if (expiresAt && expiresAt.toMillis() <= Date.now()) {
      throw new Error("This invite link has expired. Ask for a new one.");
    }

    if (inv.status === "revoked") {
      throw new Error("This invite link was revoked.");
    }
    if (inv.status !== "active") {
      throw new Error("This invite link has already been used.");
    }

    const hRef = householdDocRef(householdId);

    // Atomic join without reading household doc: Firestore rules validate via get()/getAfter()
    tx.update(hRef, {
      memberUids: arrayUnion(user.uid),
      [`members.${user.uid}`]: {
        email: user.email ?? null,
        displayName: user.displayName ?? null,
        role: "member",
        joinedAt: serverTimestamp(),
      },
      lastInviteCode: clean,
      updatedAt: serverTimestamp(),
    });

    tx.update(inviteRef, {
      status: "redeemed",
      redeemedByUid: user.uid,
      redeemedAt: serverTimestamp(),
    });

    tx.set(
      userRef,
      {
        activeHouseholdId: householdId,
        email: user.email ?? null,
        displayName: user.displayName ?? null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    return { householdId, householdName, alreadyMember: false };
  });

  return result;
}
