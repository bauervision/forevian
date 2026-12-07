"use client";
import React from "react";
import { Search, Trash2, X } from "lucide-react";
import {
  readCatRules,
  writeCatRules,
  type CategoryRule,
} from "@/lib/categoryRules";

export default function CategoryRulesManager({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [rules, setRules] = React.useState<CategoryRule[]>([]);
  const [query, setQuery] = React.useState("");
  const [showSeeds, setShowSeeds] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setRules(readCatRules());
      setQuery("");
    }
  }, [open]);

  const userRulesCount = React.useMemo(
    () => rules.filter((r) => r.source !== "seed").length,
    [rules]
  );

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return rules
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule }) => {
        if (!showSeeds && rule.source === "seed") return false;
        if (!q) return true;
        return (
          rule.key.toLowerCase().includes(q) ||
          rule.category.toLowerCase().includes(q) ||
          rule.source.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aSeed = a.rule.source === "seed" ? 1 : 0;
        const bSeed = b.rule.source === "seed" ? 1 : 0;
        if (aSeed !== bSeed) return aSeed - bSeed;
        return a.rule.key.localeCompare(b.rule.key);
      });
  }, [rules, query, showSeeds]);

  function del(originalIndex: number) {
    setRules((prev) => prev.filter((_, i) => i !== originalIndex));
  }

  function clearUserRules() {
    setRules((prev) => prev.filter((r) => r.source === "seed"));
  }

  function save() {
    writeCatRules(rules);
    onClose();
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 w-[min(780px,95vw)] rounded-2xl border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold">Learned Category Rules</h3>
            <p className="text-xs text-slate-400">
              {userRulesCount} custom rule{userRulesCount === 1 ? "" : "s"}{" "}
              saved from your edits
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showSeeds}
                onChange={(e) => setShowSeeds(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900"
              />
              Show built-in defaults
            </label>
            <button
              type="button"
              onClick={clearUserRules}
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer"
            >
              Clear custom
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/50">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter rules by merchant or category (e.g. great_clips, hair)…"
              className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear filter"
                className="absolute right-2.5 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="max-h-[55vh] overflow-auto">
          {visible.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">
              {query.trim()
                ? `No rules match “${query.trim()}”.`
                : "No custom rules yet. Change categories in the Reconciler to create rules automatically."}
            </div>
          ) : (
            <table className="w-full text-xs sm:text-sm">
              <thead className="sticky top-0 bg-slate-900 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="text-left p-2.5 w-24">Source</th>
                  <th className="text-left p-2.5">Rule Key</th>
                  <th className="text-left p-2.5 w-52">Category</th>
                  <th className="p-2.5 w-16"></th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ rule, index }) => (
                  <tr
                    key={`${rule.key}-${index}`}
                    className="border-t border-slate-800/80 hover:bg-slate-900/60"
                  >
                    <td className="p-2.5">
                      <span
                        className={[
                          "inline-block rounded-full px-2 py-0.5 text-[11px] font-medium",
                          rule.source === "seed"
                            ? "bg-slate-800 text-slate-400"
                            : "bg-cyan-500/15 text-cyan-300",
                        ].join(" ")}
                      >
                        {rule.source}
                      </span>
                    </td>
                    <td className="p-2.5 font-mono text-xs text-slate-200">
                      {rule.key}
                    </td>
                    <td className="p-2.5 text-slate-100">{rule.category}</td>
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => del(index)}
                        title="Delete rule"
                        aria-label={`Delete rule ${rule.key}`}
                        className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="p-3 border-t border-slate-800 flex items-center justify-end gap-2 bg-slate-900/50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 px-3.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-xl bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 cursor-pointer"
          >
            Save & Re-apply
          </button>
        </div>
      </div>
    </div>
  );
}
