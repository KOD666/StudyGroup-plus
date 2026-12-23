"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Plus,
  KeyRound,
  LayoutGrid,
  FolderOpen,
  Radio,
  User,
  HelpCircle,
} from "lucide-react";

import { PenUnderline } from "@/components/hover/PenUnderline";

interface WorkspaceSidebarProps {
  /** Active view highlighted in the sidebar ("overview" | "files" | "profile") */
  activeView?: "overview" | "files" | "profile";
  /** Callback to switch sections inline when already on /lounges */
  onSelectView?: (view: "overview" | "files") => void;
  /** Optional dashboard actions shown at the top of the sidebar */
  onCreateGroup?: () => void;
  onJoinGroup?: () => void;
  recentFilesCount?: number;
  activeLiveLounge?: { id: string; name: string } | null;
}

/**
 * Shared sticky workspace sidebar carrying Study Groups, Files, Live Sessions, and Profile navigation.
 */
export function WorkspaceSidebar({
  activeView,
  onSelectView,
  onCreateGroup,
  onJoinGroup,
  recentFilesCount = 0,
  activeLiveLounge,
}: WorkspaceSidebarProps) {
  const pathname = usePathname();
  const currentView =
    activeView ?? (pathname.startsWith("/profile") ? "profile" : "overview");

  const navLinkClass = (isActive: boolean) =>
    `w-full flex items-center gap-3 px-3 py-2 rounded-[var(--radius-button)] transition-colors cursor-pointer ${
      isActive
        ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-hairline)]"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-transparent"
    }`;

  return (
    <aside className="hidden xl:flex flex-col w-60 2xl:w-64 shrink-0 pr-6 xl:pr-8 border-r border-[var(--border-hairline)] bg-[var(--bg-primary)] space-y-7 sticky top-24 min-h-[calc(100vh-8rem)]">
      {/* Workspace Title */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2 h-2 bg-[var(--text-primary)] inline-block rounded-[1px]" />
          <span className="font-mono text-[0.6875rem] uppercase tracking-wider font-semibold text-[var(--text-primary)] truncate">
            Study Workspace
          </span>
        </div>
        <div className="font-mono text-[0.625rem] uppercase tracking-wider text-[var(--text-secondary)] pl-4">
          Personal Dashboard
        </div>
      </div>

      {/* Action Buttons: Create & Join (shown when dashboard callbacks are wired) */}
      {(onCreateGroup || onJoinGroup) && (
        <div className="space-y-2">
          {onCreateGroup && (
            <button
              type="button"
              data-magnetic
              onClick={onCreateGroup}
              className="w-full py-2 px-3 rounded-[var(--radius-button)] bg-[var(--invert-bg)] text-[var(--invert-text)] font-sans text-xs font-semibold uppercase tracking-wider hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-[var(--dur-fast)] cursor-pointer flex items-center justify-center gap-2 shadow-none"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Group</span>
            </button>
          )}

          {onJoinGroup && (
            <button
              type="button"
              onClick={onJoinGroup}
              className="w-full py-2 px-3 rounded-[var(--radius-button)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-overlay)] border border-[var(--border-hairline)] text-[var(--text-primary)] font-mono text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-none"
            >
              <KeyRound className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>Join with Code</span>
            </button>
          )}
        </div>
      )}

      {/* Primary Sidebar Navigation */}
      <nav aria-label="Workspace sidebar" className="space-y-1 font-sans text-xs">
        {onSelectView ? (
          <button
            type="button"
            onClick={() => onSelectView("overview")}
            className={navLinkClass(currentView === "overview")}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <PenUnderline>Study Groups</PenUnderline>
          </button>
        ) : (
          <Link href="/lounges" className={navLinkClass(currentView === "overview")}>
            <LayoutGrid className="w-3.5 h-3.5" />
            <PenUnderline>Study Groups</PenUnderline>
          </Link>
        )}

        {onSelectView ? (
          <button
            type="button"
            onClick={() => onSelectView("files")}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-[var(--radius-button)] transition-colors cursor-pointer ${
              currentView === "files"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-hairline)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-transparent"
            }`}
          >
            <span className="flex items-center gap-3">
              <FolderOpen className="w-3.5 h-3.5" />
              <PenUnderline>Shared Files &amp; Drive</PenUnderline>
            </span>
            {recentFilesCount > 0 && (
              <span className="font-mono text-[0.625rem] px-2 py-0.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                {recentFilesCount}
              </span>
            )}
          </button>
        ) : (
          <Link
            href="/lounges?section=files"
            className={navLinkClass(currentView === "files")}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <PenUnderline>Shared Files &amp; Drive</PenUnderline>
          </Link>
        )}

        {activeLiveLounge ? (
          <Link
            href={`/lounges/${activeLiveLounge.id}/room`}
            className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors group"
            title={`Join live meeting in ${activeLiveLounge.name}`}
          >
            <div className="flex items-center gap-3">
              <Radio className="w-3.5 h-3.5 text-[var(--accent-live)] animate-live-breathe" />
              <span className="text-[var(--text-primary)] font-medium">
                Live Session
              </span>
            </div>
            <span className="w-2 h-2 rounded-full bg-[var(--accent-live)] animate-live-breathe" />
          </Link>
        ) : (
          <div
            className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-button)] text-[var(--text-disabled)] cursor-default select-none"
            title="No live sessions currently in progress"
          >
            <div className="flex items-center gap-3">
              <Radio className="w-3.5 h-3.5 text-[var(--text-disabled)]" />
              <span>Live Sessions</span>
            </div>
            <span className="font-mono text-[0.625rem] text-[var(--text-disabled)]">
              Idle
            </span>
          </div>
        )}

        <Link href="/profile" className={navLinkClass(currentView === "profile")}>
          <User className="w-3.5 h-3.5" />
          <PenUnderline>Profile &amp; Settings</PenUnderline>
        </Link>
      </nav>

      {/* Bottom Help / Overview Link */}
      <div className="pt-6 border-t border-[var(--border-hairline)] space-y-1 font-sans text-xs text-[var(--text-secondary)] mt-auto">
        <Link
          href="/"
          className="flex items-center gap-2 px-3 py-2 rounded-[var(--radius-button)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          <span>Documentation</span>
        </Link>
      </div>
    </aside>
  );
}
