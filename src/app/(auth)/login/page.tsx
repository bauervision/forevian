"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { auth } from "@/lib/firebase";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { useImportProfile } from "@/lib/import/store";
import { useAuth } from "@/app/providers/AuthProvider";

function getSafeNextPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return null;
  return raw;
}

export default function Login() {
  const { profile, ready: profileReady } = useImportProfile();
  const { user, loading: authLoading } = useAuth();
  const r = useRouter();
  const redirectedRef = useRef(false);
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const getTargetPath = useCallback(() => {
    const next = getSafeNextPath();
    if (next && next !== "/login") return next;
    return profile ? "/dashboard" : "/onboarding";
  }, [profile]);

  const navigateAfterAuth = useCallback(() => {
    if (redirectedRef.current) return;
    redirectedRef.current = true;
    const target = getTargetPath();
    r.replace(target);
    // Safety fallback in case an interrupted dev/transition soft-nav stalls on /login
    window.setTimeout(() => {
      if (window.location.pathname === "/login") {
        window.location.replace(target);
      }
    }, 1500);
  }, [getTargetPath, r]);

  // Complete mobile / iOS Safari Google redirect sign-in on mount
  useEffect(() => {
    let active = true;
    getRedirectResult(auth).catch((e: unknown) => {
      if (active) setErr(friendlyAuthMessage(e));
    });
    return () => {
      active = false;
    };
  }, []);

  // Once signed in and local profile check has run, leave /login once
  useEffect(() => {
    if (!authLoading && user && profileReady) {
      navigateAfterAuth();
    }
  }, [authLoading, user, profileReady, navigateAfterAuth]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (mode === "signin") {
        await signInWithEmailAndPassword(auth, email, pass);
      } else {
        await createUserWithEmailAndPassword(auth, email, pass);
      }
      navigateAfterAuth();
    } catch (e: unknown) {
      setErr(friendlyAuthMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setBusy(true);
    setErr(null);
    const provider = new GoogleAuthProvider();
    try {
      // Try popup first (works on desktop & most Android Chrome browsers)
      await signInWithPopup(auth, provider);
      navigateAfterAuth();
    } catch (ePopup: unknown) {
      const code =
        typeof ePopup === "object" && ePopup !== null
          ? String((ePopup as { code?: unknown }).code ?? "")
          : "";
      // If user explicitly closed the popup, don't force a redirect loop
      if (code === "auth/popup-closed-by-user") {
        setErr(friendlyAuthMessage(ePopup));
        return;
      }
      // Fallback to redirect for iOS Safari / standalone PWA / popup-blocked environments
      try {
        await signInWithRedirect(auth, provider);
      } catch (eRedirect: unknown) {
        setErr(friendlyAuthMessage(eRedirect));
      }
    } finally {
      setBusy(false);
    }
  };

  if (!authLoading && user) {
    const target = getTargetPath();
    return (
      <main className="min-h-[80vh] flex items-center justify-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 p-6 bg-slate-900 text-center space-y-3">
          <h1 className="text-xl font-semibold text-white">Signed in</h1>
          <p className="text-sm text-slate-300">Redirecting you to Forevian…</p>
          <Link
            href={target}
            className="inline-block rounded-xl px-4 py-2 bg-cyan-500 text-slate-900 text-sm font-semibold hover:bg-cyan-400"
          >
            Continue now
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 p-6 bg-slate-900">
        <h1 className="text-2xl font-bold mb-4">
          {mode === "signin" ? "Sign in" : "Create account"}
        </h1>

        <form onSubmit={submit} className="space-y-3">
          <input
            className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            required
            autoComplete="email"
          />
          <input
            className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2"
            placeholder="Password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            type="password"
            required
            autoComplete={
              mode === "signin" ? "current-password" : "new-password"
            }
          />
          {err && <p className="text-red-400 text-sm">{err}</p>}
          <button
            disabled={busy}
            className="w-full rounded-xl px-4 py-2 bg-cyan-500 text-slate-900 font-semibold hover:bg-cyan-400 disabled:opacity-60 cursor-pointer"
          >
            {busy ? "..." : mode === "signin" ? "Sign in" : "Sign up"}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-700" />
          <span className="text-xs uppercase tracking-wider text-slate-400">
            or
          </span>
          <div className="h-px flex-1 bg-slate-700" />
        </div>

        <button
          type="button"
          onClick={google}
          disabled={busy}
          className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-[#1f1f1f] border border-[#dadce0] shadow-sm transition-colors hover:bg-[#f2f2f2] active:bg-[#e8eaed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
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

        <button
          type="button"
          onClick={() => setMode((m) => (m === "signin" ? "signup" : "signin"))}
          disabled={busy}
          className="mt-4 text-sm text-slate-300 underline cursor-pointer"
        >
          {mode === "signin" ? "Create an account" : "Have an account? Sign in"}
        </button>
      </div>
    </main>
  );
}

function friendlyAuthMessage(e: unknown): string {
  const errObj =
    typeof e === "object" && e !== null
      ? (e as { code?: unknown; message?: unknown })
      : null;
  const code = typeof errObj?.code === "string" ? errObj.code : "";
  const message =
    typeof errObj?.message === "string" ? errObj.message : undefined;
  switch (code) {
    case "auth/unauthorized-domain":
      return "This domain isn’t authorized for sign-in. Add it in Firebase → Auth → Settings → Authorized domains.";
    case "auth/popup-closed-by-user":
      return "Popup closed before completing sign-in. Try again, or use the Google button again.";
    case "auth/cancelled-popup-request":
      return "Another sign-in is already in progress. Please try again.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and try again.";
    default:
      return message ?? "Authentication error. Please try again.";
  }
}
