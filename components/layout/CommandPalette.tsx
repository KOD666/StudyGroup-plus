"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Calendar,
  FileText,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutGrid,
  Moon,
  Plus,
  Search,
  User,
  Video,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  BACKGROUND_META,
  BACKGROUND_STYLES,
  BackgroundStyle,
  DEFAULT_BACKGROUND_STYLE,
  readCachedBackground,
  writeCachedBackground,
} from "@/lib/theme-options";

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

type PaletteGroup =
  | "Jump to"
  | "Actions"
  | "Background"
  | "Recent documents"
  | "Settings";

interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  meta?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: (origin?: { x: number; y: number }) => void;
}

interface SearchApiItem {
  id: string;
  type: "lounge" | "asset" | "session";
  title: string;
  subtitle: string;
  link: string;
}

function renderHighlighted(label: string, query: string) {
  const q = query.trim();
  if (!q) return label;
  const idx = label.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return label;
  return (
    <>
      {label.slice(0, idx)}
      <mark className="bg-transparent text-inherit underline decoration-1 underline-offset-[3px]">
        {label.slice(idx, idx + q.length)}
      </mark>
      {label.slice(idx + q.length)}
    </>
  );
}

export function CommandPalette({ isOpen, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { toggleTheme } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchResults, setSearchResults] = useState<SearchApiItem[]>([]);
  const [currentBackground, setCurrentBackground] = useState<BackgroundStyle>(
    DEFAULT_BACKGROUND_STYLE
  );
  const [recentGroups, setRecentGroups] = useState<
    Array<{ id: string; name: string; code: string }>
  >([]);
  const [recentAssets, setRecentAssets] = useState<
    Array<{ id: string; groupId: string; title: string; fileType: string }>
  >([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const snapBarRef = useRef(true);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const skipFocusRestoreRef = useRef(false);

  // Extract active lounge id if inside /lounges/[groupId]
  const activeGroupId = useMemo(() => {
    const match = pathname?.match(/^\/lounges\/([^/]+)/);
    return match ? match[1] : null;
  }, [pathname]);

  // Restore focus to opener when palette closes (unless navigating away)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      skipFocusRestoreRef.current = false;
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    } else if (!isOpen && wasOpenRef.current) {
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (!skipFocusRestoreRef.current && target?.isConnected) {
        window.requestAnimationFrame(() => {
          target.focus();
        });
      }
      skipFocusRestoreRef.current = false;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // Reset and fetch quick context on open
  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setActiveIndex(0);
    setSearchResults([]);
    setCurrentBackground(readCachedBackground());
    snapBarRef.current = true;

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);

    let cancelled = false;
    Promise.all([
      fetch("/api/groups").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/assets?recent=true").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([gData, aData]) => {
        if (cancelled) return;
        if (Array.isArray(gData?.groups)) {
          setRecentGroups(gData.groups.slice(0, 4));
        }
        if (Array.isArray(aData?.assets)) {
          setRecentAssets(aData.assets.slice(0, 4));
        }
      })
      .catch(() => {
        // Ignore network errors inside palette prefetch
      });

    return () => {
      cancelled = true;
      window.clearTimeout(focusTimer);
    };
  }, [isOpen]);

  // Live debounced search via /api/search
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(Array.isArray(data.results) ? data.results : []);
        }
      } catch {
        // Keep local results if search request fails
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [isOpen, query]);

  const navigateTo = (href: string) => {
    skipFocusRestoreRef.current = true;
    onClose();
    router.push(href);
  };

  const getOriginForRow = (index: number) => {
    const rowRect = rowRefs.current[index]?.getBoundingClientRect();
    if (rowRect) {
      return {
        x: rowRect.left + rowRect.width / 2,
        y: rowRect.top + rowRect.height / 2,
      };
    }
    const panelRect = panelRef.current?.getBoundingClientRect();
    if (panelRect) {
      return {
        x: panelRect.left + panelRect.width / 2,
        y: panelRect.top + panelRect.height / 2,
      };
    }
    return undefined;
  };

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    if (activeGroupId) {
      list.push(
        {
          id: "lounge-overview",
          group: "Jump to",
          label: "Lounge overview",
          meta: "Tab",
          icon: LayoutGrid,
          onSelect: () => navigateTo(`/lounges/${activeGroupId}`),
        },
        {
          id: "lounge-files",
          group: "Jump to",
          label: "Files",
          meta: "Tab",
          icon: FolderOpen,
          onSelect: () => navigateTo(`/lounges/${activeGroupId}/files`),
        },
        {
          id: "lounge-quizzes",
          group: "Jump to",
          label: "Quizzes",
          meta: "Tab",
          icon: HelpCircle,
          onSelect: () => navigateTo(`/lounges/${activeGroupId}/quizzes`),
        },
        {
          id: "lounge-exam-prep",
          group: "Jump to",
          label: "Exam prep",
          meta: "Tab",
          icon: GraduationCap,
          onSelect: () => navigateTo(`/lounges/${activeGroupId}/exam-prep`),
        }
      );
    }

    list.push({
      id: "nav-dashboard",
      group: "Jump to",
      label: "Study groups dashboard",
      meta: "Page",
      icon: LayoutGrid,
      onSelect: () => navigateTo("/lounges"),
    });

    recentGroups.forEach((g) => {
      list.push({
        id: `group-${g.id}`,
        group: "Jump to",
        label: g.name,
        meta: `#${g.code}`,
        icon: LayoutGrid,
        onSelect: () => navigateTo(`/lounges/${g.id}`),
      });
    });

    // Server search results when typing
    searchResults.forEach((res) => {
      const icon =
        res.type === "lounge"
          ? LayoutGrid
          : res.type === "session"
            ? Calendar
            : FileText;
      const group: PaletteGroup =
        res.type === "asset" ? "Recent documents" : "Jump to";
      const meta =
        res.type === "lounge"
          ? "Group"
          : res.type === "session"
            ? "Session"
            : "File";

      if (!list.some((existing) => existing.id === `search-${res.type}-${res.id}`)) {
        list.push({
          id: `search-${res.type}-${res.id}`,
          group,
          label: res.title,
          meta,
          icon,
          onSelect: () => navigateTo(res.link),
        });
      }
    });

    // Actions
    if (activeGroupId) {
      list.push({
        id: "action-room",
        group: "Actions",
        label: "Enter live video meeting",
        icon: Video,
        onSelect: () => navigateTo(`/lounges/${activeGroupId}/room`),
      });
    }
    list.push(
      {
        id: "action-create-group",
        group: "Actions",
        label: "Create a study group",
        icon: Plus,
        onSelect: () => navigateTo("/lounges?modal=create"),
      },
      {
        id: "action-join-code",
        group: "Actions",
        label: "Join with an invite code",
        icon: KeyRound,
        onSelect: () => navigateTo("/lounges?modal=join"),
      },
      {
        id: "action-shared-files",
        group: "Actions",
        label: "Shared files and Drive",
        icon: FolderOpen,
        onSelect: () => navigateTo("/lounges?section=files"),
      },
      {
        id: "action-theme",
        group: "Actions",
        label: "Switch theme",
        icon: Moon,
        onSelect: (origin) => {
          toggleTheme(origin);
          onClose();
        },
      }
    );

    // Quick-switch reading background styles
    BACKGROUND_STYLES.forEach((style) => {
      const meta = BACKGROUND_META[style];
      list.push({
        id: `bg-${style}`,
        group: "Background",
        label: meta.label,
        meta: currentBackground === style ? "Active" : meta.group,
        icon: Layers,
        onSelect: () => {
          writeCachedBackground(style);
          setCurrentBackground(style);
          onClose();
        },
      });
    });

    // Recent documents (when not already duplicated by search)
    recentAssets.forEach((a) => {
      if (!list.some((item) => item.id === `search-asset-${a.id}`)) {
        list.push({
          id: `asset-${a.id}`,
          group: "Recent documents",
          label: a.title,
          meta: a.fileType.toUpperCase(),
          icon: FileText,
          onSelect: () => navigateTo(`/lounges/${a.groupId}/folios/${a.id}`),
        });
      }
    });

    // Settings
    list.push({
      id: "settings-profile",
      group: "Settings",
      label: "Profile and account",
      icon: User,
      onSelect: () => navigateTo("/profile"),
    });

    if (!q) return list;
    return list.filter((it) =>
      `${it.label} ${it.group} ${it.meta ?? ""}`.toLowerCase().includes(q)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroupId, currentBackground, query, recentAssets, recentGroups, searchResults]);

  // Keep activeIndex in bounds
  useEffect(() => {
    setActiveIndex((idx) => Math.min(idx, Math.max(items.length - 1, 0)));
  }, [items.length]);

  // Position sliding highlight bar
  useEffect(() => {
    if (!isOpen) return;
    const bar = barRef.current;
    const activeRow = rowRefs.current[activeIndex];
    if (!bar || !activeRow) return;

    if (snapBarRef.current || shouldReduceMotion) {
      bar.style.transition = "none";
      bar.style.transform = `translateY(${activeRow.offsetTop}px)`;
      void bar.offsetHeight;
      bar.style.transition = "";
      snapBarRef.current = false;
    } else {
      bar.style.transform = `translateY(${activeRow.offsetTop}px)`;
    }

    activeRow.scrollIntoView({ block: "nearest" });
  }, [activeIndex, isOpen, items, shouldReduceMotion]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((i) => (i + 1) % items.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((i) => (i - 1 + items.length) % items.length);
      }
    } else if (e.key === "Home") {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex(0);
      }
    } else if (e.key === "End") {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex(items.length - 1);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const activeItem = items[activeIndex];
      if (activeItem) {
        activeItem.onSelect(getOriginForRow(activeIndex));
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen) return null;

  let lastGroup: string | null = null;
  rowRefs.current = [];

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0.1 : 0.2 }}
          onClick={onClose}
          className="absolute inset-0 bg-[rgba(10,10,10,0.6)] backdrop-blur-xs"
        />

        <motion.div
          ref={panelRef}
          initial={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
          }
          animate={{ opacity: 1, scale: 1 }}
          exit={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
          }
          transition={{
            duration: shouldReduceMotion ? 0.15 : 0.45,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative z-10 w-full max-w-xl bg-[var(--bg-overlay)] border border-[var(--border-hairline)] rounded-[var(--radius-modal)] overflow-hidden text-[var(--text-primary)]"
        >
          <label className="flex items-center gap-3 px-4 h-[3.25rem] border-b border-[var(--border-hairline)] text-[var(--text-secondary)] focus-within:text-[var(--text-primary)]">
            <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">Search groups, documents and actions</span>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                snapBarRef.current = true;
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search groups, documents, actions"
              autoComplete="off"
              role="combobox"
              aria-expanded="true"
              aria-controls="sg-command-palette-list"
              aria-autocomplete="list"
              aria-activedescendant={
                items[activeIndex] ? `sg-pal-row-${activeIndex}` : undefined
              }
              className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[var(--size-body-lg)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] font-sans shadow-none!"
            />
            <kbd className="font-mono text-[0.6875rem] px-1.5 py-0.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              Esc
            </kbd>
          </label>

          <div
            ref={listRef}
            id="sg-command-palette-list"
            role="listbox"
            aria-label="Command palette results"
            className="relative max-h-[22rem] overflow-y-auto p-2"
          >
            {items.length > 0 && (
              <div
                ref={barRef}
                aria-hidden="true"
                className="absolute left-2 right-2 top-0 h-10 rounded-[var(--radius-button)] bg-[var(--bg-inset)] transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] motion-reduce:transition-none pointer-events-none"
              />
            )}

            {items.length === 0 ? (
              <p className="px-3 py-6 text-sm text-[var(--text-secondary)] font-sans">
                Nothing matches that. Try a group name, &ldquo;files&rdquo;, &ldquo;background&rdquo;, or &ldquo;theme&rdquo;.
              </p>
            ) : (
              items.map((item, idx) => {
                const showGroupHeader = item.group !== lastGroup;
                lastGroup = item.group;
                const Icon = item.icon;
                const isSelected = idx === activeIndex;

                return (
                  <React.Fragment key={item.id}>
                    {showGroupHeader && (
                      <div
                        role="presentation"
                        className="relative px-3 pt-2.5 pb-1 font-mono text-[0.6875rem] text-[var(--text-secondary)]"
                      >
                        {item.group}
                      </div>
                    )}
                    <button
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      id={`sg-pal-row-${idx}`}
                      type="button"
                      tabIndex={-1}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        item.onSelect({
                          x: rect.left + rect.width / 2,
                          y: rect.top + rect.height / 2,
                        });
                      }}
                      className="relative w-full h-10 px-3 rounded-[var(--radius-button)] flex items-center gap-3 text-left text-sm font-sans cursor-pointer"
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 transition-[transform,color] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] motion-reduce:transition-none motion-reduce:transform-none ${
                          isSelected
                            ? "text-[var(--text-primary)] translate-x-0.5"
                            : "text-[var(--text-secondary)]"
                        }`}
                      />
                      <span className="truncate text-[var(--text-primary)]">
                        {renderHighlighted(item.label, query)}
                      </span>
                      {item.meta && (
                        <span className="ml-auto font-mono text-[0.6875rem] text-[var(--text-secondary)] shrink-0">
                          {item.meta}
                        </span>
                      )}
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-4 px-4 py-2.5 border-t border-[var(--border-hairline)] font-mono text-[0.6875rem] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                ↑
              </kbd>
              <kbd className="px-1.5 py-0.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                ↓
              </kbd>
              move
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                Enter
              </kbd>
              open
            </span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
