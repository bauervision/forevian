"use client";

import React from "react";
import {
  Check,
  Cloud,
  CloudUpload,
  Copy,
  CreditCard,
  Download,
  Link2,
  Plus,
  Share,
  Share2,
  Smartphone,
  Trash2,
  Users,
} from "lucide-react";
import ProtectedRoute from "@/components/ProtectedRoute";
import { useAuth } from "../providers/AuthProvider";
import { useHousehold } from "../providers/HouseholdProvider";
import { usePwaInstall } from "@/lib/hooks/usePwaInstall";
import { useSpenders } from "@/lib/spenders";
import type { HouseholdInvite } from "@/lib/household";

export default function ProfilePage() {
  const { user, signOut } = useAuth();
  const pwa = usePwaInstall();
  const { map: spenderMap, setSpender, removeSpender } = useSpenders();
  const {
    household,
    members,
    isOwner,
    syncStatus,
    cloudStatementsCount,
    localMigrationAvailable,
    localStatementCount,
    migrating,
    migrateLocalToCloud,
    rename,
    createInvite,
    listInvites,
    revokeInvite,
  } = useHousehold();

  const [householdName, setHouseholdName] = React.useState("");
  const [savingName, setSavingName] = React.useState(false);
  const [nameSaved, setNameSaved] = React.useState(false);

  const [invites, setInvites] = React.useState<HouseholdInvite[]>([]);
  const [loadingInvites, setLoadingInvites] = React.useState(false);
  const [creatingInvite, setCreatingInvite] = React.useState(false);
  const [latestUrl, setLatestUrl] = React.useState<string | null>(null);
  const [copiedCode, setCopiedCode] = React.useState<string | null>(null);
  const [inviteErr, setInviteErr] = React.useState<string | null>(null);
  const [migrateMsg, setMigrateMsg] = React.useState<string | null>(null);
  const [cardDrafts, setCardDrafts] = React.useState<Record<string, string>>(
    {}
  );
  const [newCardLast4, setNewCardLast4] = React.useState("");
  const [newCardLabel, setNewCardLabel] = React.useState("");
  const [savedCardKey, setSavedCardKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCardDrafts(spenderMap);
  }, [spenderMap]);

  const handleSaveCardLabel = (l4: string) => {
    const label = (cardDrafts[l4] ?? "").trim();
    if (!label) return;
    setSpender(l4, label);
    setSavedCardKey(l4);
    window.setTimeout(() => setSavedCardKey(null), 1500);
  };

  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = newCardLast4.replace(/\D/g, "").slice(-4);
    const label = newCardLabel.trim();
    if (digits.length !== 4 || !label) return;
    setSpender(digits, label);
    setNewCardLast4("");
    setNewCardLabel("");
    setSavedCardKey(digits);
    window.setTimeout(() => setSavedCardKey(null), 1500);
  };

  React.useEffect(() => {
    if (household?.name) setHouseholdName(household.name);
  }, [household?.name]);

  const refreshInvites = React.useCallback(async () => {
    setLoadingInvites(true);
    try {
      const list = await listInvites();
      setInvites(list);
    } catch {
      // non-fatal
    } finally {
      setLoadingInvites(false);
    }
  }, [listInvites]);

  React.useEffect(() => {
    if (household?.id) {
      refreshInvites();
    }
  }, [household?.id, refreshInvites]);

  const inviteUrlFor = (code: string) => {
    if (typeof window === "undefined") return `/invite/${code}`;
    return `${window.location.origin}/invite/${code}`;
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!householdName.trim()) return;
    setSavingName(true);
    try {
      await rename(householdName);
      setNameSaved(true);
      window.setTimeout(() => setNameSaved(false), 1800);
    } finally {
      setSavingName(false);
    }
  };

  const handleCreateInvite = async () => {
    setCreatingInvite(true);
    setInviteErr(null);
    try {
      const inv = await createInvite(7);
      const url = inviteUrlFor(inv.code);
      setLatestUrl(url);
      await refreshInvites();
    } catch (e: unknown) {
      setInviteErr(
        e instanceof Error ? e.message : "Could not generate invite link."
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopy = async (code: string) => {
    const url = inviteUrlFor(code);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      setLatestUrl(url);
    }
  };

  const handleShare = async (code: string) => {
    const url = inviteUrlFor(code);
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Join ${household?.name || "our Household"} on Forevian`,
          text: `Tap this link to join ${household?.name || "our Household"} on Forevian Finance:`,
          url,
        });
        return;
      } catch {
        // user cancelled share sheet
      }
    }
    await handleCopy(code);
  };

  const handleRevoke = async (code: string) => {
    setInviteErr(null);
    try {
      await revokeInvite(code);
      if (latestUrl?.endsWith(code)) setLatestUrl(null);
      await refreshInvites();
    } catch (e: unknown) {
      setInviteErr(
        e instanceof Error ? e.message : "Could not revoke invite link."
      );
    }
  };

  const handleMigrate = async () => {
    setMigrateMsg(null);
    try {
      const res = await migrateLocalToCloud();
      setMigrateMsg(
        `Uploaded ${res.statementsUploaded} statement${
          res.statementsUploaded === 1 ? "" : "s"
        } and your local rules/categories to Firestore.`
      );
    } catch (e: unknown) {
      setMigrateMsg(
        e instanceof Error ? e.message : "Failed to migrate local data."
      );
    }
  };

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <ProtectedRoute>
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Profile &amp; Household</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border ${
              syncStatus === "synced"
                ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-300"
                : syncStatus === "error"
                  ? "border-rose-500/40 bg-rose-950/50 text-rose-300"
                  : "border-slate-700 bg-slate-900 text-slate-300"
            }`}
          >
            <Cloud className="h-3.5 w-3.5" />
            {syncStatus === "synced"
              ? `Cloud synced (${cloudStatementsCount ?? 0} statements)`
              : syncStatus === "connecting"
                ? "Connecting to cloud…"
                : syncStatus === "error"
                  ? "Cloud sync error"
                  : "Local"}
          </span>
        </div>

        {/* Account */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-3">
          <div className="text-xs uppercase tracking-wider text-slate-400">
            Account
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-medium text-white">
                {user?.displayName || user?.email || "Signed-in user"}
              </div>
              {user?.displayName && user?.email && (
                <div className="text-sm text-slate-400">{user.email}</div>
              )}
            </div>
            <button
              type="button"
              className="rounded-xl px-4 py-2 text-sm border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 cursor-pointer self-start sm:self-auto"
              onClick={() => signOut()}
            >
              Sign out
            </button>
          </div>
        </section>

        {/* Card & Spender Labels */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-semibold text-white">
              Card &amp; Spender Labels
            </h2>
          </div>
          <p className="text-sm text-slate-300">
            Map each debit or credit card’s last 4 digits to a spender name so
            statements automatically tag who made each purchase. Changes sync
            across your household.
          </p>

          {Object.keys(spenderMap).length > 0 ? (
            <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
              {Object.entries(spenderMap)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([l4, savedLabel]) => {
                  const draft = cardDrafts[l4] ?? savedLabel;
                  const dirty = draft.trim() !== savedLabel;
                  return (
                    <li
                      key={l4}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2"
                    >
                      <span className="font-mono text-sm text-slate-200 w-24 shrink-0">
                        •••• {l4}
                      </span>
                      <input
                        type="text"
                        value={draft}
                        onChange={(e) =>
                          setCardDrafts((prev) => ({
                            ...prev,
                            [l4]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleSaveCardLabel(l4);
                          }
                        }}
                        placeholder="Spender name"
                        className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-1.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={
                            !draft.trim() || (!dirty && savedCardKey !== l4)
                          }
                          onClick={() => handleSaveCardLabel(l4)}
                          className="rounded-xl bg-slate-800 border border-slate-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                        >
                          {savedCardKey === l4 ? "Saved ✓" : "Save"}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSpender(l4)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                          title={`Remove card ${l4}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    </li>
                  );
                })}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">
              No card labels saved yet. Add one below or assign them during your
              next statement import.
            </p>
          )}

          <form
            onSubmit={handleAddCard}
            className="flex flex-col sm:flex-row gap-2 pt-1"
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={newCardLast4}
              onChange={(e) =>
                setNewCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="Last 4 (e.g. 1191)"
              className="w-full sm:w-40 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white font-mono placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <input
              type="text"
              value={newCardLabel}
              onChange={(e) => setNewCardLabel(e.target.value)}
              placeholder="Spender name (e.g. Beth)"
              className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={newCardLast4.length !== 4 || !newCardLabel.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Plus className="h-4 w-4" />
              Add card
            </button>
          </form>
        </section>

        {/* Household & Members */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-semibold text-white">Household</h2>
          </div>

          <form
            onSubmit={handleRename}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={householdName}
              onChange={(e) => setHouseholdName(e.target.value)}
              disabled={!isOwner || savingName}
              placeholder="Household name"
              className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white disabled:opacity-60"
            />
            {isOwner && (
              <button
                type="submit"
                disabled={savingName || !householdName.trim()}
                className="rounded-xl bg-slate-800 border border-slate-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
              >
                {nameSaved ? "Saved ✓" : savingName ? "Saving…" : "Save name"}
              </button>
            )}
          </form>

          <div>
            <div className="text-xs uppercase tracking-wider text-slate-400 mb-2">
              Members ({members.length})
            </div>
            <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
              {members.map((m) => (
                <li
                  key={m.uid}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-white truncate">
                      {m.displayName || m.email || "Household member"}
                      {m.uid === user?.uid && (
                        <span className="ml-2 text-xs text-cyan-300">
                          (You)
                        </span>
                      )}
                    </div>
                    {m.displayName && m.email && (
                      <div className="text-xs text-slate-400 truncate">
                        {m.email}
                      </div>
                    )}
                  </div>
                  <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-xs capitalize text-slate-300 shrink-0">
                    {m.role}
                  </span>
                </li>
              ))}
              {members.length === 0 && (
                <li className="px-3.5 py-3 text-sm text-slate-400">
                  Setting up your household…
                </li>
              )}
            </ul>
          </div>

          {(localMigrationAvailable || migrateMsg) && (
            <div className="rounded-xl border border-cyan-500/40 bg-cyan-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm text-slate-200">
                {migrateMsg ? (
                  <span>{migrateMsg}</span>
                ) : (
                  <>
                    <div className="font-medium text-white">
                      Unsynced local data on this browser
                    </div>
                    <div className="text-xs text-slate-300">
                      Found {localStatementCount} statement
                      {localStatementCount === 1 ? "" : "s"} &amp; rules
                      locally. Upload to Firestore so both phones see it.
                    </div>
                  </>
                )}
              </div>
              {localMigrationAvailable && (
                <button
                  type="button"
                  disabled={migrating}
                  onClick={handleMigrate}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 shrink-0 cursor-pointer"
                >
                  <CloudUpload className="h-4 w-4" />
                  {migrating ? "Uploading…" : "Upload to Cloud"}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Install App (PWA) */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Smartphone className="h-5 w-5 text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Install Forevian App
                </h2>
                {pwa.isInstalled ? (
                  <p className="text-xs text-emerald-300 mt-0.5">
                    Installed on this device — running in standalone app mode.
                  </p>
                ) : pwa.canPromptNative ? (
                  <p className="text-xs text-slate-400 mt-0.5">
                    Add Forevian directly to your Home Screen for one-tap
                    access.
                  </p>
                ) : pwa.isIOSSafari ? (
                  <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                    In Safari, tap{" "}
                    <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-cyan-200 font-medium">
                      <Share className="h-3 w-3" /> Share
                    </span>{" "}
                    then choose{" "}
                    <strong className="text-white">Add to Home Screen</strong>.
                  </p>
                ) : pwa.isIOS ? (
                  <p className="text-xs text-slate-300 mt-0.5">
                    Open Forevian in{" "}
                    <strong className="text-white">Safari</strong>, tap{" "}
                    <strong className="text-white">Share</strong>, and choose{" "}
                    <strong className="text-white">Add to Home Screen</strong>.
                  </p>
                ) : (
                  <p className="text-xs text-slate-400 mt-0.5">
                    Use your browser’s menu (<strong>Install app</strong> or{" "}
                    <strong>Add to Home screen</strong>) to install Forevian on
                    this device.
                  </p>
                )}
              </div>
            </div>

            {pwa.isInstalled ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-950/50 px-3 py-1 text-xs font-medium text-emerald-300 shrink-0 self-start sm:self-auto">
                <Check className="h-3.5 w-3.5" /> Installed
              </span>
            ) : pwa.canPromptNative ? (
              <button
                type="button"
                disabled={pwa.installing}
                onClick={() => pwa.promptInstall()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 shrink-0 cursor-pointer self-start sm:self-auto"
              >
                <Download className="h-4 w-4" />
                {pwa.installing ? "Installing…" : "Install App"}
              </button>
            ) : null}
          </div>
        </section>

        {/* Invite Link Generator */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Link2 className="h-5 w-5 text-cyan-400" />
                <h2 className="text-lg font-semibold text-white">
                  Invite Spouse or Partner
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Generate a single-use 7-day link. When they open it on their
                phone and sign up or sign in, they’ll automatically join this
                household.
              </p>
            </div>
            <button
              type="button"
              disabled={creatingInvite || !household?.id}
              onClick={handleCreateInvite}
              className="rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 shrink-0 cursor-pointer self-start sm:self-auto"
            >
              {creatingInvite ? "Creating…" : "+ Create Invite Link"}
            </button>
          </div>

          {inviteErr && <p className="text-sm text-rose-400">{inviteErr}</p>}

          {latestUrl && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3.5 space-y-2">
              <div className="text-xs font-medium text-emerald-300">
                Invite link ready — send this to your partner:
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  readOnly
                  value={latestUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-slate-200"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(latestUrl.split("/").pop() || "")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 cursor-pointer"
                  >
                    {copiedCode === latestUrl.split("/").pop() ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={() =>
                        handleShare(latestUrl.split("/").pop() || "")
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Share
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Invite list */}
          <div>
            <div className="text-xs uppercase tracking-wider text-slate-400 mb-2">
              Recent Invites
            </div>
            {loadingInvites ? (
              <div className="text-xs text-slate-400 py-2">Loading…</div>
            ) : invites.length === 0 ? (
              <div className="text-xs text-slate-400 py-2">
                No invite links created yet.
              </div>
            ) : (
              <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
                {invites.map((inv) => {
                  const expired =
                    inv.status === "active" &&
                    inv.expiresAt?.toMillis?.() <= Date.now();
                  const effectiveStatus = expired ? "expired" : inv.status;
                  const expDate = inv.expiresAt?.toDate?.()
                    ? inv.expiresAt.toDate().toLocaleDateString()
                    : "";
                  return (
                    <li
                      key={inv.code}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-slate-200 truncate">
                          /invite/{inv.code.slice(0, 10)}…
                        </div>
                        <div className="text-slate-400 mt-0.5">
                          Expires {expDate}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 border capitalize ${
                            effectiveStatus === "active"
                              ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-300"
                              : effectiveStatus === "redeemed"
                                ? "border-cyan-500/40 bg-cyan-950/50 text-cyan-300"
                                : "border-slate-700 bg-slate-900 text-slate-400"
                          }`}
                        >
                          {effectiveStatus}
                        </span>
                        {effectiveStatus === "active" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCopy(inv.code)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-slate-200 hover:bg-slate-800 cursor-pointer"
                              title="Copy invite link"
                            >
                              {copiedCode === inv.code ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              Copy
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevoke(inv.code)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2 py-1 text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                              title="Revoke invite link"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Revoke
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </main>
    </ProtectedRoute>
  );
}
