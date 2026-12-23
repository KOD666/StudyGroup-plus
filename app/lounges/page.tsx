"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { motion, useReducedMotion } from "framer-motion";
import {
  Plus,
  ArrowRight,
  AlertCircle,
  Calendar,
  FileText,
  CheckCircle2,
  LayoutGrid,
  KeyRound,
  Download,
  FolderOpen,
  User,
} from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { WorkspaceSidebar } from "@/components/layout/WorkspaceSidebar";
import { CreateLoungeModal } from "@/components/lounges/CreateLoungeModal";
import { BookHinge } from "@/components/hover/BookHinge";
import { LoungeCover } from "@/components/lounges/LoungeCover";
import { SharedFilesDrivePanel } from "@/components/files/SharedFilesDrivePanel";
import type { CoverStyle } from "@/lib/theme-options";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  Card,
  CardHeader,
  CardContent,
  CardFooter,
} from "@/components/ui/Card";
import { GreetingClock } from "@/components/dashboard/GreetingClock";
import { RouteTransition } from "@/components/motion/RouteTransition";
import { CardSpotlight } from "@/components/motion/CardSpotlight";
import { MagneticSkew } from "@/components/motion/MagneticSkew";
import { ArrowHover } from "@/components/motion/ArrowHover";

interface GroupItem {
  id: string;
  name: string;
  description: string | null;
  code: string;
  creatorId: string;
  coverStyle?: CoverStyle;
  createdAt: string;
  role: "creator" | "member";
  joinedAt: string;
}

interface RecentAsset {
  id: string;
  groupId: string;
  groupName: string;
  title: string;
  fileType: string;
  sizeBytes: number;
  createdAt: string;
}

export default function LoungesDashboardPage() {
  const router = useRouter();
  const { user, isLoaded: isUserLoaded } = useUser();
  const shouldReduceMotion = useReducedMotion();

  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [recentAssets, setRecentAssets] = useState<RecentAsset[]>([]);
  const [upcomingSessions, setUpcomingSessions] = useState<
    Array<{
      id: string;
      groupId: string;
      groupName: string;
      groupCode: string;
      title: string;
      description: string | null;
      scheduledAt: string;
      status: string;
    }>
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"create" | "join">("create");
  const [activeSection, setActiveSection] = useState<"overview" | "files">(
    "overview"
  );
  const [activeLiveGroup, setActiveLiveGroup] = useState<GroupItem | null>(
    null
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const checkActiveLiveGroups = useCallback(async (groupItems: GroupItem[]) => {
    for (const g of groupItems) {
      try {
        const res = await fetch(`/api/groups/${g.id}/sessions/active`);
        if (res.ok) {
          const data = await res.json();
          if (data.active && data.session) {
            setActiveLiveGroup(g);
            return;
          }
        }
      } catch {
        // continue checking
      }
    }
    setActiveLiveGroup(null);
  }, []);

  const fetchGroups = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/groups");
      if (!res.ok) {
        throw new Error(`Failed to fetch study groups (${res.status})`);
      }
      const data = await res.json();
      const loadedGroups = data.groups || [];
      setGroups(loadedGroups);
      checkActiveLiveGroups(loadedGroups);
    } catch (err: unknown) {
      console.error("Error fetching study groups:", err);
      setError(
        err instanceof Error ? err.message : "Failed to load study groups"
      );
    } finally {
      setIsLoading(false);
    }
  }, [checkActiveLiveGroups]);

  const fetchRecentAssets = useCallback(async () => {
    try {
      const res = await fetch("/api/assets?recent=true");
      if (res.ok) {
        const data = await res.json();
        setRecentAssets(data.assets || []);
      }
    } catch (err: unknown) {
      console.error("Error fetching recent assets:", err);
    }
  }, []);

  const fetchUpcomingSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/sessions/upcoming");
      if (res.ok) {
        const data = await res.json();
        setUpcomingSessions(data.sessions || []);
      }
    } catch (err: unknown) {
      console.error("Error fetching upcoming sessions:", err);
    }
  }, []);

  useEffect(() => {
    if (isUserLoaded && user) {
      fetchGroups();
      fetchRecentAssets();
      fetchUpcomingSessions();
    } else if (isUserLoaded && !user) {
      setIsLoading(false);
    }
  }, [
    isUserLoaded,
    user,
    fetchGroups,
    fetchRecentAssets,
    fetchUpcomingSessions,
  ]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const section = params.get("section");
    const modal = params.get("modal");
    if (section === "files") {
      setActiveSection("files");
    }
    if (modal === "create" || modal === "join") {
      setModalTab(modal);
      setIsModalOpen(true);
    }
  }, []);

  const scholarName = user?.firstName || user?.username || "Member";
  const activeLounge = activeLiveGroup;

  useEffect(() => {
    const resetSelection = () => setSelectedGroupId(null);
    window.addEventListener("pageshow", resetSelection);
    return () => window.removeEventListener("pageshow", resetSelection);
  }, []);

  const getCardDelay = (index: number) => {
    if (shouldReduceMotion) return 0;
    const total = Math.max(1, groups.length);
    const step = Math.min(0.06, 0.5 / total);
    return index * step;
  };

  const handleDownloadAsset = async (assetId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const res = await fetch(`/api/assets/${assetId}/download`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to get download link");
      }
      const data = await res.json();
      const a = document.createElement("a");
      a.href = data.downloadUrl;
      if (data.filename) {
        a.download = data.filename;
      }
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err: unknown) {
      console.error("Download error:", err);
    }
  };

  return (
    <RouteTransition className="bg-[var(--bg-primary)] flex flex-col font-sans text-[var(--text-primary)] selection:bg-[var(--invert-bg)] selection:text-[var(--invert-text)] min-h-screen">
      <AppHeader activeLoungesCount={groups.length} />

      <div className="flex-1 w-full px-6 sm:px-8 lg:px-10 xl:px-12 py-8 sm:py-10 flex gap-8 xl:gap-10 items-start">
        {/* Left Sidebar Navigation (Primary Workspace + Nav Items) */}
        <WorkspaceSidebar
          activeView={activeSection}
          onSelectView={setActiveSection}
          onCreateGroup={() => {
            setModalTab("create");
            setIsModalOpen(true);
          }}
          onJoinGroup={() => {
            setModalTab("join");
            setIsModalOpen(true);
          }}
          recentFilesCount={recentAssets.length}
          activeLiveLounge={activeLounge}
        />

        {/* Main Content Area */}
        <main
          data-inertia-scroll
          className="flex-1 min-w-0 space-y-8"
        >
          {/* Compact Section Switcher on < xl screens where sidebar is collapsed */}
          <div className="xl:hidden flex items-center gap-1 p-1 rounded-[var(--radius-button)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] max-w-full overflow-x-auto w-fit font-mono text-xs">
            <button
              type="button"
              onClick={() => setActiveSection("overview")}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-[calc(var(--radius-button)-2px)] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeSection === "overview"
                  ? "bg-[var(--invert-bg)] text-[var(--invert-text)] font-medium"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("files")}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-[calc(var(--radius-button)-2px)] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeSection === "files"
                  ? "bg-[var(--invert-bg)] text-[var(--invert-text)] font-medium"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Shared Files</span>
            </button>
            <Link
              href="/profile"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-[calc(var(--radius-button)-2px)] whitespace-nowrap shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span>Profile</span>
            </Link>
          </div>

          {activeSection === "files" ? (
            <SharedFilesDrivePanel
              groups={groups}
              currentUserId={user?.id}
              onAssetsChanged={fetchRecentAssets}
            />
          ) : (
            <>
              {/* Top Header & Greeting Bar */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[var(--border-hairline)]">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="w-2 h-2 bg-[var(--text-primary)] inline-block rounded-[1px]" />
                <span className="font-mono text-xs uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                  Matriculation Academic Archive
                </span>
              </div>
              <h1 className="font-serif text-[clamp(2.5rem,4vw,3.5rem)] leading-none font-normal text-[var(--text-primary)] tracking-normal">
                Good {new Date().getHours() < 12 ? "morning" : "afternoon"},{" "}
                <span className="italic font-normal">{scholarName}</span>
              </h1>
            </div>

            {/* Right Header: Greeting Clock (Removed academic term 2025 per instruction) */}
            <div className="flex items-center self-start lg:self-end px-4 py-2 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
              <GreetingClock />
            </div>
          </div>

          {/* Error Notification */}
          {error && (
            <div className="p-4 bg-[var(--bg-elevated)] border border-[var(--border-focus)] rounded-[var(--radius-card)] flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[var(--text-primary)] shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-sans text-sm font-medium text-[var(--text-primary)]">
                    Unable to Load Study Groups
                  </h4>
                  <p className="font-sans text-xs text-[var(--text-secondary)] mt-0.5">
                    {error}
                  </p>
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={fetchGroups}>
                Retry
              </Button>
            </div>
          )}

          {/* Active Live Room Banner (Only shown when an actual group room exists) */}
          {activeLounge && (
            <div className="bg-[var(--bg-elevated)] rounded-[var(--radius-card)] border border-[var(--border-hairline)] p-6 sm:p-7 relative overflow-hidden transition-[border-color]">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="space-y-3 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-2 px-2 py-1 rounded-[var(--radius-button)] border border-[rgba(229,72,77,0.4)] bg-[var(--accent-live-wash)] text-[var(--accent-live)] font-mono text-xs uppercase tracking-wider font-semibold">
                      <span className="w-2 h-2 rounded-full bg-[var(--accent-live)] animate-live-breathe" />
                      Live Study Room Active
                    </span>
                    <span className="font-mono text-xs text-[var(--text-secondary)] px-2 py-0.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                      Invite Code: #{activeLounge.code}
                    </span>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                      {activeLounge.role === "creator" ? "Host" : "Enrolled"}
                    </span>
                  </div>

                  <h2 className="font-sans text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    {activeLounge.name}
                  </h2>

                  <p className="font-sans text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {activeLounge.description ||
                      "Active study group workspace with collaborative notes, shared documents, and live video meeting."}
                  </p>
                </div>

                <Link href={`/lounges/${activeLounge.id}/room`}>
                  <button
                    type="button"
                    data-magnetic
                    className="magnetic-cta px-5 py-2 rounded-[var(--radius-button)] bg-[var(--invert-bg)] text-[var(--invert-text)] font-sans text-xs font-semibold uppercase tracking-wider hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-[var(--dur-fast)] shadow-none flex items-center gap-2 cursor-pointer"
                  >
                    <span>Enter Live Room</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </Link>
              </div>
            </div>
          )}

          {/* 2-Column Grid: Groups Section (8 cols) + Right Sidebar (4 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Main Study Groups Section */}
            <div className="lg:col-span-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-sans text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)]">
                    Active Study Groups
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--text-secondary)] whitespace-nowrap">
                    {String(groups.length).padStart(2, "0")} Enrolled
                  </span>
                </div>

                <div className="flex xl:hidden items-center gap-2 flex-wrap">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="whitespace-nowrap"
                    icon={<KeyRound className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setModalTab("join");
                      setIsModalOpen(true);
                    }}
                  >
                    Join with Code
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    className="whitespace-nowrap"
                    icon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setModalTab("create");
                      setIsModalOpen(true);
                    }}
                  >
                    Convene Group
                  </Button>
                </div>
              </div>

              {isLoading ? (
                /* Skeleton Loading Shimmer matching final card height */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6" aria-busy="true" aria-label="Loading study groups">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] overflow-hidden"
                    >
                      <div className="px-5 py-4 border-b border-[var(--border-hairline)] space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="h-4 w-20 rounded-[4px] skeleton-shimmer" />
                          <div className="h-3 w-12 rounded-[4px] skeleton-shimmer" />
                        </div>
                        <div className="h-5 w-3/4 rounded-[4px] skeleton-shimmer" />
                      </div>
                      <div className="p-5 sm:p-6 space-y-2">
                        <div className="h-3.5 w-full rounded-[4px] skeleton-shimmer" />
                        <div className="h-3.5 w-5/6 rounded-[4px] skeleton-shimmer" />
                      </div>
                      <div className="px-5 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 flex items-center justify-between">
                        <div className="h-3 w-20 rounded-[4px] skeleton-shimmer" />
                        <div className="h-3 w-24 rounded-[4px] skeleton-shimmer" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : groups.length === 0 ? (
                <EmptyState
                  title="No active study groups"
                  description="Create your first study group or enter an invite code to start collaborating with your peers."
                  action={
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Plus className="w-3.5 h-3.5" />}
                        onClick={() => {
                          setModalTab("create");
                          setIsModalOpen(true);
                        }}
                      >
                        Create Study Group
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<KeyRound className="w-3.5 h-3.5" />}
                        onClick={() => {
                          setModalTab("join");
                          setIsModalOpen(true);
                        }}
                      >
                        Join with Code
                      </Button>
                    </>
                  }
                />
              ) : (
                /* Only real user-created groups */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {groups.map((group, idx) => {
                    const isSelected = selectedGroupId === group.id;
                    const hasSelection = selectedGroupId !== null;
                    return (
                    <motion.div
                      key={group.id}
                      initial={
                        shouldReduceMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: 24 }
                      }
                      animate={{
                        opacity: hasSelection && !isSelected ? 0.88 : 1,
                        y: 0,
                        scale: shouldReduceMotion
                          ? 1
                          : isSelected
                            ? 1.015
                            : hasSelection
                              ? 0.992
                              : 1,
                      }}
                      transition={{
                        duration: shouldReduceMotion ? 0.15 : isSelected ? 0.22 : 0.45,
                        delay: hasSelection ? 0 : getCardDelay(idx),
                        ease: isSelected
                          ? [0.34, 1.56, 0.64, 1]
                          : [0.16, 1, 0.3, 1],
                      }}
                      whileTap={
                        shouldReduceMotion ? undefined : { scale: 0.98 }
                      }
                      className="h-full"
                    >
                      <Link
                        href={`/lounges/${group.id}`}
                        onClick={() => setSelectedGroupId(group.id)}
                        className="block h-full rounded-[var(--radius-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
                      >
                      <MagneticSkew
                        transformFactor={0.05}
                        rotateFactor={0.04}
                        className="h-full"
                      >
                        <CardSpotlight
                          glowColor="rgba(239, 70, 57, 0.08)"
                          borderColor="rgba(239, 70, 57, 0.3)"
                          className="h-full rounded-[var(--radius-card)]"
                        >
                          <Card
                            variant="elevated"
                            className="group flex flex-col justify-between h-full overflow-hidden hover:border-[var(--border-hover)] transition-colors duration-[var(--dur-fast)]"
                          >
                            <BookHinge
                              inside={
                                <>
                                  <span>{group.role === "creator" ? "Your group" : "Member"}</span>
                                  <span className="font-serif text-base text-[var(--text-primary)]">
                                    Open the workspace
                                  </span>
                                </>
                              }
                            >
                              <LoungeCover
                                name={group.name}
                                style={group.coverStyle}
                                className="h-20 w-full shrink-0 rounded-t-[var(--radius-card)] border-b border-[var(--border-hairline)]"
                              />
                            </BookHinge>
                            <CardHeader className="pb-3">
                              <div className="flex items-center justify-between mb-2">
                                <span className="font-mono text-[0.6875rem] uppercase tracking-wider px-2 py-0.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--text-secondary)]">
                                  #{group.code}
                                </span>
                                <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)]">
                                  {group.role === "creator"
                                    ? "Owner"
                                    : "Member"}
                                </span>
                              </div>
                              <h4 className="font-serif text-lg font-normal text-[var(--text-primary)] group-hover:underline transition-colors leading-snug tracking-normal">
                                {group.name}
                              </h4>
                            </CardHeader>

                            <CardContent className="pt-0 flex-1">
                              <p className="font-sans text-xs text-[var(--text-secondary)] line-clamp-3 leading-relaxed">
                                {group.description ||
                                  "Shared study workspace with documents, notes, and live video meeting."}
                              </p>
                            </CardContent>

                            <CardFooter className="flex items-center justify-between text-xs font-mono text-[var(--text-secondary)] pt-3 border-t border-[var(--border-hairline)]">
                              <span>
                                {new Date(group.createdAt).toLocaleDateString()}
                              </span>
                              <span className="flex items-center gap-2 group-hover:text-[var(--text-primary)] transition-colors text-xs font-mono">
                                Enter Workspace <ArrowHover size={14} />
                              </span>
                            </CardFooter>
                          </Card>
                        </CardSpotlight>
                      </MagneticSkew>
                      </Link>
                    </motion.div>
                    );
                  })}
                </div>
              )}

              {/* Milestone Progress Bar (Only shown when user has groups) */}
              {groups.length > 0 && (
                <div className="p-4 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-4 h-4 text-[var(--text-secondary)]" />
                    <div>
                      <div className="font-sans text-xs font-medium text-[var(--text-primary)]">
                        Active Study Enrolment
                      </div>
                      <div className="font-mono text-[0.6875rem] text-[var(--text-secondary)]">
                        {groups.length}{" "}
                        {groups.length === 1 ? "group" : "groups"} active in
                        your workspace
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-32 sm:w-44 h-1.5 rounded-full bg-[var(--bg-inset)] overflow-hidden">
                      <div className="h-full bg-[var(--text-primary)] rounded-full w-full" />
                    </div>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                      100%
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Right Sidebar */}
            <motion.div
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: shouldReduceMotion ? 0.15 : 0.45,
                delay: shouldReduceMotion ? 0 : 0.1,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="lg:col-span-4 space-y-6"
            >
              {/* Upcoming Sessions Card (Fed by real scheduled sessions) */}
              <div className="p-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)] mb-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span className="font-sans text-sm font-semibold text-[var(--text-primary)] truncate">
                      Upcoming Sessions
                    </span>
                  </div>
                  <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] whitespace-nowrap shrink-0">
                    {upcomingSessions.length} Scheduled
                  </span>
                </div>

                {upcomingSessions.length > 0 ? (
                  <div className="space-y-2">
                    {upcomingSessions.slice(0, 5).map((session) => (
                      <Link
                        key={session.id}
                        href={`/lounges/${session.groupId}`}
                        className="p-2 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] flex items-center justify-between gap-3 group hover:border-[var(--border-hover)] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Calendar className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                          <div className="min-w-0">
                            <div className="font-mono text-xs text-[var(--text-primary)] truncate group-hover:underline">
                              {session.title}
                            </div>
                            <div className="font-mono text-[0.625rem] text-[var(--text-secondary)] truncate">
                              {session.groupName} •{" "}
                              {new Date(session.scheduledAt).toLocaleString(
                                [],
                                {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }
                              )}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] shrink-0 transition-colors" />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    compact
                    title="Nothing scheduled"
                    description="Plan a session from any lounge and your group gets the invite in chat."
                  />
                )}
              </div>

              {/* Recent Notes & Transcripts (Wired to Real Assets) */}
              <div className="p-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)] mb-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span className="font-sans text-sm font-semibold text-[var(--text-primary)] truncate">
                      Recent Notes &amp; Transcripts
                    </span>
                  </div>
                  <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] whitespace-nowrap shrink-0">
                    {recentAssets.length} Files
                  </span>
                </div>

                {recentAssets.length > 0 ? (
                  <div className="space-y-2">
                    {recentAssets.slice(0, 5).map((asset) => (
                      <Link
                        key={asset.id}
                        href={`/lounges/${asset.groupId}/folios/${asset.id}`}
                        className="p-2 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] flex items-center justify-between gap-3 group hover:border-[var(--border-hover)] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                          <div className="min-w-0">
                            <div className="font-mono text-xs text-[var(--text-primary)] truncate group-hover:underline">
                              {asset.title}
                            </div>
                            <div className="font-mono text-[0.625rem] text-[var(--text-secondary)] truncate">
                              {asset.groupName}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleDownloadAsset(asset.id, e)}
                          className="p-1 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer shrink-0"
                          title="Download document"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    compact
                    title="No notes yet"
                    description="Uploaded documents and session transcripts will appear here."
                  />
                )}
              </div>
            </motion.div>
          </div>
            </>
          )}
        </main>
      </div>

      {/* Footer (Clean Grounded Editorial Footer) */}
      <footer className="w-full border-t border-[var(--border-hairline)] bg-[var(--bg-inset)] py-6 px-6 sm:px-8 lg:px-10 xl:px-12 text-xs font-mono text-[var(--text-secondary)] mt-auto">
        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>© 2026 StudyGroup+ • Collaborative Study Workspace</p>
          <div className="flex items-center gap-4">
            <Link
              href="/lounges"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Study Groups
            </Link>
            <span>•</span>
            <Link
              href="/profile"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Profile
            </Link>
            <span>•</span>
            <Link
              href="/"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Home
            </Link>
            <span>•</span>
            <a
              href="#"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Back to top ↑
            </a>
          </div>
        </div>
      </footer>

      {/* Create / Join Study Group Modal */}
      <CreateLoungeModal
        isOpen={isModalOpen}
        initialTab={modalTab}
        onClose={() => setIsModalOpen(false)}
        onLoungeCreated={(newId) => {
          fetchGroups();
          router.push(`/lounges/${newId}`);
        }}
      />
    </RouteTransition>
  );
}
