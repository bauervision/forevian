"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import {
  useCategories,
  type Category,
} from "@/app/providers/CategoriesProvider";
import CategoryManagerDialog from "@/components/CategoryManagerDialog";
import { fuzzyScoreCategory } from "@/lib/categories/fuzzy";

type ExtraOption = {
  slug: string;
  label: string;
  icon?: string;
  count?: number;
};

type Props = {
  /** Category identity should be the slug */
  value: string; // slug
  onChange: (slug: string) => void;
  disabled?: boolean;
  /** Optional top "All categories" style option for filter mode */
  allOption?: ExtraOption;
  /** Optional per-slug transaction counts to display alongside options */
  counts?: Record<string, number>;
  /** Hide "+ Add Category…" action (e.g. when used as a filter) */
  hideAdd?: boolean;
  /** Optional whitelist of slugs to display (currently selected value is always included) */
  onlySlugs?: Set<string>;
  /** Placeholder text for the search input */
  searchPlaceholder?: string;
  /** Optional className for the trigger button */
  className?: string;
};

type MenuItem = {
  slug: string;
  name: string;
  icon?: string;
  hint?: string;
  count?: number;
  isAll?: boolean;
};

const MENU_WIDTH = 264;
const MAX_MENU_HEIGHT = 320;

function CategorySelect({
  value,
  onChange,
  disabled = false,
  allOption,
  counts,
  hideAdd = false,
  onlySlugs,
  searchPlaceholder = "Search categories…",
  className = "",
}: Props) {
  const { categories, findBySlug, findByNameCI } = useCategories();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [openMgr, setOpenMgr] = React.useState(false);
  const [awaitingNew, setAwaitingNew] = React.useState(false);
  const [coords, setCoords] = React.useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const beforeSlugsRef = React.useRef<string[] | null>(null);
  const listboxId = React.useId();

  const sortedCategories = React.useMemo(() => {
    const arr = [...categories].filter((c) => {
      if (!onlySlugs) return true;
      return onlySlugs.has(c.slug) || c.slug === value;
    });
    arr.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    );
    const i = arr.findIndex((c) => c.name.toLowerCase() === "uncategorized");
    if (i >= 0) {
      const [u] = arr.splice(i, 1);
      arr.push(u);
    }
    return arr;
  }, [categories, onlySlugs, value]);

  // Normalize legacy name-based value to slug
  React.useEffect(() => {
    if (!value) return;
    if (allOption && value === allOption.slug) return;
    if (findBySlug(value)) return;
    const legacy = findByNameCI(value);
    if (legacy) onChange(legacy.slug);
  }, [value, allOption, findBySlug, findByNameCI, onChange]);

  // Auto-select newly created category when CategoryManagerDialog closes
  React.useEffect(() => {
    if (openMgr || !awaitingNew) return;
    setAwaitingNew(false);

    const before = new Set(beforeSlugsRef.current ?? []);
    beforeSlugsRef.current = null;

    const added = categories.filter((c) => !before.has(c.slug));
    if (added.length > 0) {
      const pick =
        added.find((c) => c.name.toLowerCase() !== "uncategorized") ?? added[0];
      onChange(pick.slug);
      triggerRef.current?.focus();
    }
  }, [openMgr, awaitingNew, categories, onChange]);

  const filteredItems = React.useMemo<MenuItem[]>(() => {
    const q = query.trim();
    const out: MenuItem[] = [];

    if (allOption) {
      const score = q ? fuzzyScoreCategory(q, allOption.label) : 1;
      if (score > 0) {
        out.push({
          slug: allOption.slug,
          name: allOption.label,
          icon: allOption.icon,
          count: allOption.count,
          isAll: true,
        });
      }
    }

    if (!q) {
      for (const c of sortedCategories) {
        out.push({
          slug: c.slug,
          name: c.name,
          icon: c.icon,
          hint: c.hint,
          count: counts ? (counts[c.slug] ?? 0) : undefined,
        });
      }
      return out;
    }

    const scored = sortedCategories
      .map((c) => ({
        cat: c,
        score: fuzzyScoreCategory(q, c.name, c.hint),
      }))
      .filter((x) => x.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.cat.name.localeCompare(b.cat.name, undefined, {
            sensitivity: "base",
          })
      );

    for (const { cat } of scored) {
      out.push({
        slug: cat.slug,
        name: cat.name,
        icon: cat.icon,
        hint: cat.hint,
        count: counts ? (counts[cat.slug] ?? 0) : undefined,
      });
    }

    return out;
  }, [allOption, sortedCategories, query, counts]);

  const selectedLabel = React.useMemo(() => {
    if (allOption && value === allOption.slug) {
      return {
        icon: allOption.icon ?? "",
        name: allOption.label,
        count: allOption.count,
      };
    }
    const found: Category | undefined =
      findBySlug(value) || findByNameCI(value);
    if (found) {
      return {
        icon: found.icon ?? "",
        name: found.name,
        count: counts ? counts[found.slug] : undefined,
      };
    }
    return {
      icon: "",
      name: value || "Uncategorized",
      count: undefined,
    };
  }, [allOption, value, findBySlug, findByNameCI, counts]);

  const computeCoords = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();

    // Auto-close if trigger scrolled completely out of viewport
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      return null;
    }

    const width = Math.max(MENU_WIDTH, Math.min(rect.width + 40, 320));
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = spaceBelow < 260 && spaceAbove > spaceBelow;

    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - width - 8)
    );
    const top = openUp
      ? Math.max(8, rect.top - 6)
      : Math.min(window.innerHeight - 8, rect.bottom + 6);

    return { top, left, width, openUp };
  }, []);

  const updatePosition = React.useCallback(() => {
    const next = computeCoords();
    if (!next) {
      setOpen(false);
      return;
    }
    setCoords(next);
  }, [computeCoords]);

  const openMenu = React.useCallback(
    (initialQuery = "") => {
      if (disabled) return;
      const next = computeCoords();
      if (!next) return;
      setCoords(next);
      setQuery(initialQuery);
      setOpen(true);
    },
    [disabled, computeCoords]
  );

  // Immediately focus search input synchronously the first frame the portal mounts
  const focusedForOpenRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!open) {
      focusedForOpenRef.current = false;
      return;
    }
    if (!coords || focusedForOpenRef.current) return;
    const input = searchRef.current;
    if (input) {
      focusedForOpenRef.current = true;
      input.focus({ preventScroll: true });
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [open, coords]);

  // Attach global listeners while open
  React.useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        (triggerRef.current && triggerRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const onScroll = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      updatePosition();
    };

    const onResize = () => updatePosition();

    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);

    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, updatePosition]);

  // Reset active highlight when query or list changes
  React.useEffect(() => {
    if (!open) return;
    if (query.trim()) {
      setActiveIndex(0);
    } else {
      const idx = filteredItems.findIndex((item) => item.slug === value);
      setActiveIndex(idx >= 0 ? idx : 0);
    }
  }, [open, query, filteredItems, value]);

  // Keep highlighted option scrolled into view
  React.useEffect(() => {
    if (!open) return;
    const btn = itemRefs.current[activeIndex];
    btn?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const handleSelect = (slug: string) => {
    setOpen(false);
    setQuery("");
    if (slug !== value) {
      onChange(slug);
    }
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleOpenAdd = () => {
    setOpen(false);
    setQuery("");
    beforeSlugsRef.current = categories.map((c) => c.slug);
    setAwaitingNew(true);
    setOpenMgr(true);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!filteredItems.length) return;
      setActiveIndex((prev) => (prev + 1) % filteredItems.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!filteredItems.length) return;
      setActiveIndex(
        (prev) => (prev - 1 + filteredItems.length) % filteredItems.length
      );
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const chosen = filteredItems[activeIndex] ?? filteredItems[0];
      if (chosen) {
        handleSelect(chosen.slug);
      } else if (!hideAdd) {
        handleOpenAdd();
      }
    }
  };

  return (
    <>
      <div className="inline-flex items-center">
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          onClick={() => {
            if (disabled) return;
            if (open) {
              setOpen(false);
            } else {
              openMenu("");
            }
          }}
          onKeyDown={(e) => {
            if (disabled || open) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              openMenu("");
              return;
            }
            if (
              e.key.length === 1 &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              e.key !== " "
            ) {
              e.preventDefault();
              openMenu(e.key);
            }
          }}
          className={[
            "inline-flex items-center justify-between gap-2 bg-slate-900 text-slate-100 border border-slate-700 hover:border-slate-500 rounded-2xl px-3 py-1 text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
            open ? "border-cyan-500/70 ring-1 ring-cyan-500/30" : "",
            className,
          ].join(" ")}
        >
          <span className="truncate flex items-center gap-1.5">
            {selectedLabel.icon && (
              <span aria-hidden="true">{selectedLabel.icon}</span>
            )}
            <span className="truncate">{selectedLabel.name}</span>
            {typeof selectedLabel.count === "number" && (
              <span className="text-xs text-slate-400">
                ({selectedLabel.count})
              </span>
            )}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
              open ? "rotate-180 text-cyan-300" : ""
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              left: coords.left,
              width: coords.width,
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp
                ? window.innerHeight - coords.top
                : undefined,
            }}
            className="z-50 rounded-2xl border border-slate-700 bg-slate-950/95 backdrop-blur-md shadow-2xl shadow-black/60 overflow-hidden"
          >
            {/* Fuzzy search input */}
            <div className="p-2 border-b border-slate-800">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  ref={searchRef}
                  type="text"
                  autoFocus
                  role="combobox"
                  aria-expanded={open}
                  aria-autocomplete="list"
                  aria-controls={listboxId}
                  aria-activedescendant={
                    filteredItems[activeIndex]
                      ? `${listboxId}-opt-${activeIndex}`
                      : undefined
                  }
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={searchPlaceholder}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                    className="absolute right-2 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category options */}
            <div
              id={listboxId}
              role="listbox"
              style={{ maxHeight: MAX_MENU_HEIGHT }}
              className="overflow-y-auto py-1"
            >
              {filteredItems.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  No categories match &ldquo;{query.trim()}&rdquo;
                </div>
              ) : (
                filteredItems.map((item, idx) => {
                  const isSelected = item.slug === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.slug}
                      id={`${listboxId}-opt-${idx}`}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(item.slug)}
                      className={[
                        "w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors cursor-pointer",
                        isActive
                          ? "bg-cyan-500/20 text-white"
                          : "text-slate-200 hover:bg-slate-800/80",
                        item.isAll
                          ? "border-b border-slate-800/80 mb-1 pb-2 font-medium"
                          : "",
                      ].join(" ")}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-4 text-center shrink-0">
                          {item.icon || (item.isAll ? "✦" : "•")}
                        </span>
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {typeof item.count === "number" && (
                          <span className="rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 tabular-nums">
                            {item.count}
                          </span>
                        )}
                        {isSelected && (
                          <Check
                            className="h-3.5 w-3.5 text-cyan-400"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Pinned "+ Add Category…" action */}
            {!hideAdd && (
              <div className="border-t border-slate-800 p-1">
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="w-full flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/15 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Add Category…</span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}

      {openMgr && (
        <CategoryManagerDialog
          open
          onClose={() => setOpenMgr(false)}
          onAdded={(cat) => {
            onChange(cat.slug);
            setTimeout(() => triggerRef.current?.focus(), 0);
          }}
        />
      )}
    </>
  );
}

export default CategorySelect;
