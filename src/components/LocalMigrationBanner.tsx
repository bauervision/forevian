"use client";

import React from "react";
import { CloudUpload, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/app/providers/AuthProvider";
import { useHousehold } from "@/app/providers/HouseholdProvider";

export default function LocalMigrationBanner() {
  const { user } = useAuth();
  const {
    localMigrationAvailable,
    localStatementCount,
    migrating,
    migrateLocalToCloud,
  } = useHousehold();

  const [dismissed, setDismissed] = React.useState(false);
  const [doneMsg, setDoneMsg] = React.useState<string | null>(null);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!user) {
      setDoneMsg(null);
      setErrMsg(null);
    }
  }, [user]);

  if (!user) return null;

  if (doneMsg) {
    return (
      <div className="mx-auto max-w-6xl px-4 pt-3">
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{doneMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setDoneMsg(null)}
            className="text-xs text-emerald-300 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  if (!localMigrationAvailable || dismissed) return null;

  const handleUpload = async () => {
    setErrMsg(null);
    try {
      const res = await migrateLocalToCloud();
      setDoneMsg(
        `Synced ${res.statementsUploaded} statement${
          res.statementsUploaded === 1 ? "" : "s"
        } and your rules/categories to your Household cloud.`
      );
    } catch (e: unknown) {
      const msg =
        e instanceof Error ? e.message : "Failed to sync local data to cloud.";
      setErrMsg(msg);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pt-3">
      <div className="rounded-2xl border border-cyan-500/40 bg-cyan-950/40 px-4 py-3 text-sm text-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CloudUpload className="h-5 w-5 text-cyan-300 shrink-0 mt-0.5" />
          <div>
            <div className="font-medium text-white">
              Local data found on this browser (
              {localStatementCount > 0
                ? `${localStatementCount} statement${localStatementCount === 1 ? "" : "s"}`
                : "categories & rules"}
              )
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Upload it to your shared Household cloud so your spouse and other
              devices stay in sync.
            </p>
            {errMsg && <p className="text-xs text-rose-400 mt-1">{errMsg}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={migrating}
            onClick={handleUpload}
            className="rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 cursor-pointer"
          >
            {migrating ? "Syncing…" : "Sync to Cloud"}
          </button>
          <button
            type="button"
            disabled={migrating}
            onClick={() => setDismissed(true)}
            className="rounded-xl border border-slate-600 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
}
