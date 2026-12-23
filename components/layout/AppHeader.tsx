"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Bell,
  LogOut,
  FileText,
  Calendar,
  Video,
  CheckCheck,
} from "lucide-react";
import { UserButton, useUser, SignOutButton } from "@clerk/nextjs";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { StudyGroupLogo } from "@/components/icons/StudyGroupLogo";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { toast } from "@/components/ui/Toaster";

interface AppHeaderProps {
  activeLoungesCount?: number;
}

interface NotificationItem {
  id: string;
  type: "session_started" | "session_scheduled" | "asset_uploaded";
  groupId: string;
  referenceId: string | null;
  title: string;
  message: string;
  link: string;
  readAt: string | null;
  createdAt: string;
}

function formatRelativeTime(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function AppHeader({}: AppHeaderProps) {
  const router = useRouter();
  const { user } = useUser();

  // Command Palette state
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  // Notification state
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const notificationRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const isInitialLoadRef = useRef(true);
  const knownNotificationIdsRef = useRef<Set<string>>(new Set());

  // Scroll-direction hide/show state (GPU transform only; disabled under reduced motion)
  const [isHeaderHidden, setIsHeaderHidden] = useState(false);
  const [hasFocusWithin, setHasFocusWithin] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const lastScrollYRef = useRef(0);
  const isOverlayOpenRef = useRef(false);
  const hasFocusWithinRef = useRef(false);

  useEffect(() => {
    isOverlayOpenRef.current = isPaletteOpen || isNotificationOpen;
    if (isPaletteOpen || isNotificationOpen) {
      setIsHeaderHidden(false);
    }
  }, [isPaletteOpen, isNotificationOpen]);

  useEffect(() => {
    hasFocusWithinRef.current = hasFocusWithin;
    if (hasFocusWithin) {
      setIsHeaderHidden(false);
    }
  }, [hasFocusWithin]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const syncPreference = () => {
      setPrefersReducedMotion(mediaQuery.matches);
      if (mediaQuery.matches) {
        setIsHeaderHidden(false);
      }
    };

    syncPreference();
    mediaQuery.addEventListener("change", syncPreference);
    return () => mediaQuery.removeEventListener("change", syncPreference);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || prefersReducedMotion) {
      setIsHeaderHidden(false);
      return;
    }

    lastScrollYRef.current = window.scrollY;
    let rafId: number | null = null;

    const updateHeaderVisibility = () => {
      rafId = null;
      const currentY = Math.max(0, window.scrollY);
      const delta = currentY - lastScrollYRef.current;

      const focusedInside =
        hasFocusWithinRef.current ||
        Boolean(headerRef.current?.matches(":focus-within"));

      if (isOverlayOpenRef.current || focusedInside || currentY <= 72) {
        setIsHeaderHidden(false);
        lastScrollYRef.current = currentY;
        return;
      }

      if (delta > 4) {
        setIsHeaderHidden(true);
        lastScrollYRef.current = currentY;
      } else if (delta < -4) {
        setIsHeaderHidden(false);
        lastScrollYRef.current = currentY;
      }
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateHeaderVisibility);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [prefersReducedMotion]);

  // Global Ctrl+K / Cmd+K shortcut for Command Palette
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  // Notifications polling (Item 9: ~20s, paused when tab hidden)
  const fetchNotifications = useCallback(async () => {
    if (!user || (typeof document !== "undefined" && document.hidden)) return;
    try {
      const res = await fetch("/api/notifications");
      if (!res.ok) return;
      const data = await res.json();
      const items: NotificationItem[] = data.notifications || [];
      const count: number = data.unreadCount ?? 0;

      if (!isInitialLoadRef.current) {
        // Trigger toast for new unread notifications
        const newUnread = items.filter(
          (n) => !n.readAt && !knownNotificationIdsRef.current.has(n.id)
        );
        if (newUnread.length > 0) {
          newUnread.forEach((n) => {
            toast.info(n.title, n.message, {
              onClick: () => {
                markAsRead(n.id);
                router.push(n.link);
              },
            });
          });
        }
      } else {
        isInitialLoadRef.current = false;
      }

      items.forEach((n) => knownNotificationIdsRef.current.add(n.id));
      setNotifications(items);
      setUnreadCount(count);
    } catch (err) {
      console.error("Failed to poll notifications:", err);
    }
  }, [user, router]);

  useEffect(() => {
    if (!user) return;
    fetchNotifications();

    const interval = setInterval(() => {
      fetchNotifications();
    }, 20000); // 20-second polling

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        fetchNotifications();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user, fetchNotifications]);

  // Mark notifications read
  const markAsRead = async (notificationId?: string) => {
    try {
      await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          notificationId ? { notificationId } : { markAll: true }
        ),
      });

      if (notificationId) {
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notificationId
              ? { ...n, readAt: new Date().toISOString() }
              : n
          )
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } else {
        setNotifications((prev) =>
          prev.map((n) => ({ ...n, readAt: new Date().toISOString() }))
        );
        setUnreadCount(0);
      }
    } catch (err) {
      console.error("Failed to mark notifications read:", err);
    }
  };

  const handleNotificationClick = (item: NotificationItem) => {
    if (!item.readAt) {
      markAsRead(item.id);
    }
    setIsNotificationOpen(false);
    router.push(item.link);
  };

  // Close notification dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        notificationRef.current &&
        !notificationRef.current.contains(target)
      ) {
        setIsNotificationOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getNotificationIcon = (type: NotificationItem["type"]) => {
    switch (type) {
      case "session_started":
        return <Video className="w-4 h-4 text-[var(--text-primary)] shrink-0" />;
      case "session_scheduled":
        return <Calendar className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />;
      case "asset_uploaded":
        return <FileText className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />;
    }
  };

  const shouldHideHeader =
    !prefersReducedMotion &&
    isHeaderHidden &&
    !hasFocusWithin &&
    !isPaletteOpen &&
    !isNotificationOpen;

  return (
    <>
      <header
        ref={headerRef}
        onFocusCapture={() => setHasFocusWithin(true)}
        onBlurCapture={(e) => {
          const next = e.relatedTarget as Node | null;
          if (!headerRef.current?.contains(next)) {
            setHasFocusWithin(false);
          }
        }}
        className={`w-full sticky top-0 z-40 bg-[var(--bg-elevated)]/95 backdrop-blur-md border-b border-[var(--border-hairline)] ${
          prefersReducedMotion
            ? "translate-y-0"
            : `transition-transform duration-[var(--dur-base)] ease-[var(--ease-out-quart)] will-change-transform ${
                shouldHideHeader ? "-translate-y-full" : "translate-y-0"
              }`
        }`}
      >
        <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-12 h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Brand Logo */}
          <div className="flex items-center gap-3 shrink-0">
            <Link href="/lounges" className="flex items-center gap-2 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)] rounded-[var(--radius-button)]">
              <StudyGroupLogo
                size={24}
                className="text-[var(--text-primary)] group-hover:opacity-80 transition-opacity shrink-0"
              />
              <span className="font-serif text-xl sm:text-2xl font-normal tracking-tight text-[var(--text-primary)] group-hover:opacity-80 transition-opacity whitespace-nowrap">
                StudyGroup<span className="italic font-normal">+</span>
              </span>
            </Link>
          </div>

          {/* Right: Command Palette, Notifications, User Profile, Log Out */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Keyboard-first Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setIsPaletteOpen(true)}
              aria-label="Open command palette"
              className="inline-flex items-center justify-between gap-3 bg-[var(--bg-inset)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] rounded-[var(--radius-button)] text-xs py-2 px-2 sm:px-3 sm:w-56 md:w-64 lg:w-72 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-[border-color,color] duration-[var(--dur-fast)] font-sans cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline truncate">
                  Search groups, notes, actions...
                </span>
              </span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 font-mono text-[0.625rem] px-2 py-0.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] shrink-0">
                Ctrl K
              </kbd>
            </button>

            {/* Stateful Notification Menu (Item 9) */}
            <div className="relative" ref={notificationRef}>
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => setIsNotificationOpen(!isNotificationOpen)}
                className="p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] rounded-[var(--radius-button)] transition-colors duration-[var(--dur-fast)] relative cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
              >
                <Bell className="w-4 h-4" />
                {/* Unread count badge */}
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--invert-bg)] text-[var(--invert-text)] font-mono text-[9px] font-bold flex items-center justify-center">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {isNotificationOpen && (
                <div className="fixed inset-x-4 top-[4.5rem] sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 bg-[var(--bg-overlay)] border border-[var(--border-hairline)] rounded-[var(--radius-card)] shadow-xl z-50 font-sans text-xs overflow-hidden">
                  <div className="flex items-center justify-between p-3 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] uppercase font-semibold">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-[var(--text-primary)] font-medium">
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markAsRead()}
                        className="text-[0.6875rem] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 transition-colors"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Mark all read</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                    {notifications.length === 0 ? (
                      <div className="py-8 px-4 text-center text-[var(--text-secondary)]">
                        <p className="font-sans text-xs">
                          No notifications yet
                        </p>
                        <p className="font-mono text-[0.6875rem] text-[var(--text-secondary)] mt-1">
                          Updates on meetings and uploaded material will appear
                          here
                        </p>
                      </div>
                    ) : (
                      notifications.map((n) => {
                        const isUnread = !n.readAt;
                        return (
                          <div
                            key={n.id}
                            onClick={() => handleNotificationClick(n)}
                            className={`p-3 cursor-pointer transition-colors flex items-start gap-3 ${
                              isUnread
                                ? "bg-[var(--bg-inset)]/60 hover:bg-[var(--bg-inset)]"
                                : "hover:bg-[var(--bg-inset)]/40 opacity-80 hover:opacity-100"
                            }`}
                          >
                            <div className="mt-0.5">
                              {getNotificationIcon(n.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1">
                                <p
                                  className={`text-xs truncate ${
                                    isUnread
                                      ? "font-semibold text-[var(--text-primary)]"
                                      : "font-normal text-[var(--text-primary)]"
                                  }`}
                                >
                                  {n.title}
                                </p>
                                <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] shrink-0">
                                  {formatRelativeTime(n.createdAt)}
                                </span>
                              </div>
                              <p className="text-[0.6875rem] text-[var(--text-secondary)] mt-0.5 line-clamp-2">
                                {n.message}
                              </p>
                            </div>
                            {isUnread && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-primary)] mt-2 shrink-0" />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Theme Toggle */}
            <div className="shrink-0">
              <ThemeToggle size="sm" />
            </div>

            {/* Profile & User Controls */}
            <div className="flex items-center gap-2 pl-2 sm:pl-2 border-l border-[var(--border-hairline)] shrink-0">
              <UserButton
                appearance={{
                  elements: {
                    avatarBox:
                      "w-8 h-8 rounded-[var(--radius-button)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] transition-colors",
                  },
                }}
              />
              {user && (
                <span className="hidden 2xl:inline-block font-mono text-xs text-[var(--text-secondary)] truncate max-w-[100px]">
                  {user.firstName || user.username || "Member"}
                </span>
              )}

              {/* Log Out Button */}
              <SignOutButton redirectUrl="/">
                <button
                  type="button"
                  className="hidden md:flex whitespace-nowrap shrink-0 px-2 py-1 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] transition-colors duration-[var(--dur-fast)] items-center gap-2 cursor-pointer shadow-none"
                  title="Log Out of StudyGroup+"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Log Out</span>
                </button>
              </SignOutButton>
            </div>
          </div>
        </div>
      </header>
      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
      />
    </>
  );
}
