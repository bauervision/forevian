// lib/import/store.ts
"use client";
import { ImportProfile } from "./profile";
import { subscribeDoc, setWithRev, debounce } from "@/lib/fx";
import { useHouseholdId } from "@/app/providers/HouseholdProvider";
import { householdStateDocRef } from "@/lib/household";
import React from "react";

const LS_KEY = "ui.import.profile.v1";

export function loadLocalProfile(): ImportProfile | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as ImportProfile) : null;
  } catch {
    return null;
  }
}
export function saveLocalProfile(p: ImportProfile) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(p));
  } catch {}
}

export function useImportProfile() {
  const householdId = useHouseholdId();
  const [profile, setProfile] = React.useState<ImportProfile | null>(null);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    const local = loadLocalProfile();
    if (local) setProfile(local);
    setReady(true);
  }, []);

  React.useEffect(() => {
    if (!householdId) return;
    const ref = householdStateDocRef(householdId, "importProfile");
    return subscribeDoc<{ profile: ImportProfile; rev: number }>(
      ref,
      (data) => {
        if (!data?.profile) return;
        saveLocalProfile(data.profile);
        setProfile((prev) => {
          const next = data.profile ?? null;
          const same = JSON.stringify(prev ?? null) === JSON.stringify(next);
          return same ? prev : next;
        });
      }
    );
  }, [householdId]);

  const saveRemote = React.useMemo(
    () =>
      debounce(async (p: ImportProfile) => {
        if (!householdId) return;
        const ref = householdStateDocRef(householdId, "importProfile");
        await setWithRev(ref, { profile: p });
      }, 500),
    [householdId]
  );

  const updateProfile = React.useCallback(
    (p: ImportProfile) => {
      saveLocalProfile(p);
      setProfile(p);
      saveRemote(p);
    },
    [saveRemote]
  );

  return { profile, updateProfile, ready };
}
