// src/lib/hooks/usePwaInstall.ts
"use client";

import React from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export type PwaInstallState = {
  ready: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isIOSSafari: boolean;
  canPromptNative: boolean;
  installing: boolean;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
};

let deferredPromptGlobal: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    nav.standalone === true
  );
}

function detectIOS(): { isIOS: boolean; isIOSSafari: boolean } {
  if (typeof window === "undefined") {
    return { isIOS: false, isIOSSafari: false };
  }
  const ua = window.navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  // iOS Chrome/Firefox/Edge use CriOS/FxiOS/EdgiOS; Safari does not
  const isIOSSafari =
    isIOS && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return { isIOS, isIOSSafari };
}

export function usePwaInstall(): PwaInstallState {
  const [ready, setReady] = React.useState(false);
  const [isInstalled, setIsInstalled] = React.useState(false);
  const [isIOS, setIsIOS] = React.useState(false);
  const [isIOSSafari, setIsIOSSafari] = React.useState(false);
  const [hasPrompt, setHasPrompt] = React.useState(false);
  const [installing, setInstalling] = React.useState(false);

  React.useEffect(() => {
    setIsInstalled(detectStandalone());
    const ios = detectIOS();
    setIsIOS(ios.isIOS);
    setIsIOSSafari(ios.isIOSSafari);
    setHasPrompt(!!deferredPromptGlobal);
    setReady(true);

    const onSync = () => setHasPrompt(!!deferredPromptGlobal);
    listeners.add(onSync);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptGlobal = e as BeforeInstallPromptEvent;
      notifyListeners();
    };

    const onAppInstalled = () => {
      deferredPromptGlobal = null;
      setIsInstalled(true);
      notifyListeners();
    };

    const mql = window.matchMedia?.("(display-mode: standalone)");
    const onDisplayMode = () => setIsInstalled(detectStandalone());

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    mql?.addEventListener?.("change", onDisplayMode);

    return () => {
      listeners.delete(onSync);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
      mql?.removeEventListener?.("change", onDisplayMode);
    };
  }, []);

  const promptInstall = React.useCallback(async () => {
    if (!deferredPromptGlobal) return "unavailable" as const;
    setInstalling(true);
    try {
      await deferredPromptGlobal.prompt();
      const choice = await deferredPromptGlobal.userChoice;
      if (choice.outcome === "accepted") {
        deferredPromptGlobal = null;
        notifyListeners();
      }
      return choice.outcome;
    } finally {
      setInstalling(false);
    }
  }, []);

  return {
    ready,
    isInstalled,
    isIOS,
    isIOSSafari,
    canPromptNative: hasPrompt && !isInstalled,
    installing,
    promptInstall,
  };
}
