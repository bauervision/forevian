"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { Download, Share, Smartphone, X } from "lucide-react";
import { usePwaInstall } from "@/lib/hooks/usePwaInstall";

const DISMISS_KEY = "forevian.pwaPrompt.dismissedUntil.v1";
const DISMISS_DAYS = 14;

function isDismissedNow(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Number(raw) > Date.now();
  } catch {
    return false;
  }
}

export default function InstallAppPrompt() {
  const pathname = usePathname();
  const isDemo = pathname?.startsWith("/demo") ?? false;
  const {
    ready,
    isInstalled,
    isIOS,
    isIOSSafari,
    canPromptNative,
    installing,
    promptInstall,
  } = usePwaInstall();

  const [dismissed, setDismissed] = React.useState(true);

  React.useEffect(() => {
    setDismissed(isDismissedNow());
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      const until = Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000;
      localStorage.setItem(DISMISS_KEY, String(until));
    } catch {}
  };

  const handleInstall = async () => {
    const outcome = await promptInstall();
    if (outcome === "dismissed") {
      handleDismiss();
    }
  };

  if (!ready || isDemo || isInstalled || dismissed) return null;
  if (!canPromptNative && !isIOS) return null;

  return (
    <div className="fixed bottom-3 left-3 right-3 z-40 pb-[env(safe-area-inset-bottom)] pointer-events-none flex justify-center">
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-cyan-500/40 bg-slate-900/95 backdrop-blur px-4 py-3 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-xl border border-cyan-500/40 bg-cyan-500/10 grid place-items-center shrink-0 mt-0.5">
            <Smartphone className="h-4 w-4 text-cyan-300" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">
              Install Forevian on your phone
            </div>

            {canPromptNative ? (
              <p className="text-xs text-slate-300 mt-0.5">
                Add Forevian to your home screen for one-tap access and a
                full-screen app experience.
              </p>
            ) : isIOSSafari ? (
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                Tap{" "}
                <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-cyan-200 font-medium">
                  <Share className="h-3 w-3" /> Share
                </span>{" "}
                at the bottom of Safari, then choose{" "}
                <strong className="text-white">Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                Open this link in <strong className="text-white">Safari</strong>
                , tap <strong className="text-white">Share</strong>, then choose{" "}
                <strong className="text-white">Add to Home Screen</strong>.
              </p>
            )}

            {canPromptNative && (
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={installing}
                  onClick={handleInstall}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  {installing ? "Installing…" : "Install App"}
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="rounded-xl border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Not now
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install prompt"
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
