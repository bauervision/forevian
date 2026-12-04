"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  AlertTriangle,
  Users,
  ArrowRight,
  Loader2,
} from "lucide-react";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/app/providers/AuthProvider";
import { useHousehold } from "@/app/providers/HouseholdProvider";
import { getHouseholdInvite, type HouseholdInvite } from "@/lib/household";

export default function ClientInviteAccept({ code }: { code: string }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { acceptInvite } = useHousehold();

  const [invite, setInvite] = React.useState<HouseholdInvite | null>(null);
  const [loadingInvite, setLoadingInvite] = React.useState(true);
  const [inviteErr, setInviteErr] = React.useState<string | null>(null);

  // Inline auth state (for invitees opening the link on iPhone/Android while signed out)
  const [mode, setMode] = React.useState<"signup" | "signin">("signup");
  const [email, setEmail] = React.useState("");
  const [pass, setPass] = React.useState("");
  const [authBusy, setAuthBusy] = React.useState(false);
  const [authErr, setAuthErr] = React.useState<string | null>(null);

  // Redemption state
  const [joining, setJoining] = React.useState(false);
  const [joinedName, setJoinedName] = React.useState<string | null>(null);
  const [joinErr, setJoinErr] = React.useState<string | null>(null);

  // Complete mobile Google redirect sign-in on mount
  React.useEffect(() => {
    getRedirectResult(auth).catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : "Sign-in failed.";
      setAuthErr(msg);
    });
  }, []);

  // Load invite metadata
  React.useEffect(() => {
    let active = true;
    setLoadingInvite(true);
    setInviteErr(null);
    getHouseholdInvite(code)
      .then((inv) => {
        if (!active) return;
        if (!inv) {
          setInviteErr("This invite link was not found.");
          setInvite(null);
          return;
        }
        setInvite(inv);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setInviteErr(
          e instanceof Error ? e.message : "Could not load invite link."
        );
      })
      .finally(() => {
        if (active) setLoadingInvite(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  const isExpired =
    !!invite?.expiresAt && invite.expiresAt.toMillis() <= Date.now();
  const isInvalid =
    !invite || invite.status !== "active" || isExpired || !!inviteErr;

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthErr(null);
    try {
      if (mode === "signup") {
        await createUserWithEmailAndPassword(auth, email, pass);
      } else {
        await signInWithEmailAndPassword(auth, email, pass);
      }
    } catch (err: unknown) {
      setAuthErr(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAuth = async () => {
    setAuthBusy(true);
    setAuthErr(null);
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (ePopup: unknown) {
      const errCode =
        typeof ePopup === "object" && ePopup !== null
          ? String((ePopup as { code?: unknown }).code ?? "")
          : "";
      if (errCode === "auth/popup-closed-by-user") {
        setAuthErr("Popup closed before sign-in completed. Please try again.");
        return;
      }
      try {
        await signInWithRedirect(auth, provider);
      } catch (eRedirect: unknown) {
        setAuthErr(
          eRedirect instanceof Error
            ? eRedirect.message
            : "Google sign-in failed."
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleJoin = async () => {
    setJoining(true);
    setJoinErr(null);
    try {
      const res = await acceptInvite(code);
      setJoinedName(res.householdName);
      window.setTimeout(() => {
        router.replace("/dashboard");
      }, 900);
    } catch (err: unknown) {
      setJoinErr(
        err instanceof Error ? err.message : "Failed to join household."
      );
    } finally {
      setJoining(false);
    }
  };

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-xl">
        {loadingInvite || authLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-slate-300">
            <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
            <span>Checking invite link…</span>
          </div>
        ) : joinedName ? (
          <div className="text-center py-4 space-y-3">
            <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
            <h1 className="text-xl font-bold text-white">
              Welcome to {joinedName}!
            </h1>
            <p className="text-sm text-slate-300">
              Your household finances are syncing now. Taking you to the
              Dashboard…
            </p>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Open Dashboard <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : isInvalid ? (
          <div className="text-center py-4 space-y-3">
            <AlertTriangle className="h-11 w-11 text-amber-400 mx-auto" />
            <h1 className="text-xl font-bold text-white">
              Invite link unavailable
            </h1>
            <p className="text-sm text-slate-300">
              {inviteErr ||
                (invite?.status === "redeemed"
                  ? "This invite link has already been used."
                  : invite?.status === "revoked"
                    ? "This invite link was revoked."
                    : isExpired
                      ? "This invite link has expired. Ask your partner for a fresh link."
                      : "This invite link is no longer valid.")}
            </p>
            <div className="pt-2">
              <Link
                href={user ? "/dashboard" : "/login"}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-600 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
              >
                {user ? "Go to Dashboard" : "Go to Sign in"}
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-xl border border-cyan-500/40 bg-cyan-500/10 grid place-items-center shrink-0">
                <Users className="h-5 w-5 text-cyan-300" />
              </div>
              <div>
                <div className="text-xs uppercase tracking-wider text-cyan-300 font-medium">
                  Household Invite
                </div>
                <h1 className="text-xl font-bold text-white mt-0.5">
                  Join {invite.householdName}
                </h1>
                <p className="text-sm text-slate-300 mt-1">
                  {invite.createdByName ||
                    invite.createdByEmail ||
                    "Your partner"}{" "}
                  invited you to share statements, categories, and budgets in
                  Forevian.
                </p>
              </div>
            </div>

            {user ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm">
                  <div className="text-xs text-slate-400">Signed in as</div>
                  <div className="font-medium text-white">
                    {user.email || user.displayName || "Your account"}
                  </div>
                </div>

                {joinErr && <p className="text-sm text-rose-400">{joinErr}</p>}

                <button
                  type="button"
                  disabled={joining}
                  onClick={handleJoin}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 cursor-pointer"
                >
                  {joining ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Joining household…
                    </>
                  ) : (
                    <>
                      Accept Invite &amp; Join
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-slate-400">
                  Create your account or sign in below to accept this invite.
                </p>

                <button
                  type="button"
                  onClick={handleGoogleAuth}
                  disabled={authBusy}
                  className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-[#1f1f1f] border border-[#dadce0] shadow-sm transition-colors hover:bg-[#f2f2f2] active:bg-[#e8eaed] disabled:opacity-60 cursor-pointer"
                >
                  <svg
                    className="h-5 w-5 shrink-0"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>

                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-700" />
                  <span className="text-xs uppercase tracking-wider text-slate-400">
                    or use email
                  </span>
                  <div className="h-px flex-1 bg-slate-700" />
                </div>

                <form onSubmit={handleEmailAuth} className="space-y-3">
                  <input
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    type="email"
                    required
                    autoComplete="email"
                  />
                  <input
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                    placeholder="Password (min 6 characters)"
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                    type="password"
                    required
                    minLength={6}
                    autoComplete={
                      mode === "signin" ? "current-password" : "new-password"
                    }
                  />
                  {authErr && (
                    <p className="text-rose-400 text-sm">{authErr}</p>
                  )}
                  <button
                    disabled={authBusy}
                    className="w-full rounded-xl px-4 py-2 bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400 disabled:opacity-60 cursor-pointer"
                  >
                    {authBusy
                      ? "Working…"
                      : mode === "signup"
                        ? "Create Account"
                        : "Sign In"}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() =>
                    setMode((m) => (m === "signup" ? "signin" : "signup"))
                  }
                  className="text-xs text-slate-300 underline cursor-pointer"
                >
                  {mode === "signup"
                    ? "Already have an account? Sign in"
                    : "Need an account? Create one"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
