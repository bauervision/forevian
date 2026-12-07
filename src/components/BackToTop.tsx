"use client";

import React from "react";
import { ArrowUp } from "lucide-react";

const SHOW_AFTER_PX = 320;

export default function BackToTop() {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > SHOW_AFTER_PX);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const scrollToTop = () => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label="Back to top"
      title="Back to top"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={[
        "fixed right-4 sm:right-6 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-30",
        "inline-flex items-center gap-1.5 rounded-full",
        "border border-cyan-500/40 bg-slate-900/90 backdrop-blur-md",
        "px-3 py-3 sm:px-4 sm:py-2.5 text-xs font-semibold text-cyan-200",
        "shadow-lg shadow-black/40 transition-all duration-200 cursor-pointer",
        "hover:bg-cyan-500 hover:text-slate-950 hover:border-cyan-400",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950",
        visible
          ? "opacity-100 translate-y-0 pointer-events-auto"
          : "opacity-0 translate-y-3 pointer-events-none",
      ].join(" ")}
    >
      <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">Back to top</span>
    </button>
  );
}
