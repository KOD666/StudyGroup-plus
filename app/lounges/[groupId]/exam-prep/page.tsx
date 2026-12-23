"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { motion, useReducedMotion } from "framer-motion";
import { AppHeader } from "@/components/layout/AppHeader";
import { LoungeSubNav } from "@/components/lounge/LoungeSubNav";
import { RouteTransition } from "@/components/motion/RouteTransition";
import { DocumentUnmask } from "@/components/motion/DocumentUnmask";
import { BlueprintPanel } from "@/components/exam-prep/blueprint/BlueprintPanel";
import { BulletGamePanel } from "@/components/exam-prep/bullet-game/BulletGamePanel";
import { AcronymGamePanel } from "@/components/exam-prep/acronym-game/AcronymGamePanel";
import { ChallengesPanel } from "@/components/exam-prep/challenges/ChallengesPanel";

type ExamPrepTab = "blueprint" | "bullet" | "acronym" | "challenges";

const EXAM_PREP_TABS: { key: ExamPrepTab; label: string }[] = [
  { key: "blueprint", label: "Pass Blueprint" },
  { key: "bullet", label: "Bullet Game" },
  { key: "acronym", label: "Acronym Game" },
  { key: "challenges", label: "Peer Challenges" },
];

export default function LoungeExamPrepPage() {
  const params = useParams();
  const groupId = params?.groupId as string;
  const { user } = useUser();
  const currentUserId = user?.id;
  const shouldReduceMotion = useReducedMotion();
  const hasSwitchedRef = useRef(false);

  const [activeTab, setActiveTab] = useState<ExamPrepTab>("blueprint");
  const [group, setGroup] = useState<{ id: string; name: string } | null>(null);
  const [memberCount, setMemberCount] = useState<number>(0);
  const [isLoungeOwner, setIsLoungeOwner] = useState(false);

  const fetchGroupMeta = useCallback(async () => {
    if (!groupId) return;
    try {
      const res = await fetch(`/api/groups/${groupId}`);
      if (res.ok) {
        const data = await res.json();
        setGroup(data.group ?? null);
        setMemberCount(data.members?.length || 0);
        setIsLoungeOwner(data.callerRole === "creator");
      }
    } catch (e) {
      console.error("Failed to load group:", e);
    }
  }, [groupId]);

  useEffect(() => {
    fetchGroupMeta();
  }, [fetchGroupMeta]);

  const handleTabSelect = (tabKey: ExamPrepTab) => {
    hasSwitchedRef.current = true;
    setActiveTab(tabKey);
  };

  return (
    <RouteTransition className="bg-[var(--bg-primary)] flex flex-col font-sans min-h-screen overflow-x-clip text-[var(--text-primary)]">
      <AppHeader />

      <main className="flex-1 w-full overflow-x-clip px-6 sm:px-8 lg:px-10 xl:px-12 py-8">
        <div className="flex items-center gap-2 pb-4 text-xs text-[var(--text-secondary)]">
          <Link
            href="/lounges"
            className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-fast)]"
          >
            Study Groups
          </Link>
          <span className="text-[var(--text-disabled)]">/</span>
          <Link
            href={`/lounges/${groupId}`}
            className="hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-fast)]"
          >
            {group?.name || "Lounge"}
          </Link>
          <span className="text-[var(--text-disabled)]">/</span>
          <span className="text-[var(--text-primary)] font-medium">Exam Prep</span>
        </div>

        <LoungeSubNav groupId={groupId} memberCount={memberCount} />

        <div className="space-y-6 overflow-x-clip">
          {/* Sticky tool ledger on desktop; stacks cleanly on phone */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-4 border-b border-[var(--border-hairline)] md:sticky md:top-16 md:z-20 md:bg-[var(--bg-primary)]/95 md:backdrop-blur-sm md:py-4">
            <div>
              <h1 className="font-serif text-3xl font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">
                Exam Prep
              </h1>
              <p className="font-sans text-xs text-[var(--text-secondary)] mt-1">
                Past-paper topic frequency, timed bullet drills, acronym recall, and peer challenges.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Exam prep tools"
              className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-inset)] rounded-[var(--radius-button)] border border-[var(--border-hairline)] w-fit max-w-full"
            >
              {EXAM_PREP_TABS.map((tab) => {
                const selected = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`exam-prep-tab-${tab.key}`}
                    aria-selected={selected}
                    aria-controls={`exam-prep-panel-${tab.key}`}
                    onClick={() => handleTabSelect(tab.key)}
                    className={`px-3 py-1.5 rounded-[calc(var(--radius-button)-2px)] font-mono text-xs transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                      selected
                        ? "bg-[var(--invert-bg)] text-[var(--invert-text)] font-medium"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subtle sticky stacking deck offset frame behind active exam-prep panel */}
          <div className="relative pt-3 sm:pt-4 overflow-x-clip">
            <div
              aria-hidden="true"
              className="pointer-events-none hidden sm:block absolute inset-x-4 top-0 h-5 rounded-t-[var(--radius-card)] border-x border-t border-[var(--border-hairline)] bg-[var(--bg-inset)]"
              style={{ transform: "scale(0.975)" }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none hidden sm:block absolute inset-x-2 top-1.5 h-5 rounded-t-[var(--radius-card)] border-x border-t border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
              style={{ transform: "scale(0.99)" }}
            />

            <motion.section
              key={activeTab}
              role="tabpanel"
              id={`exam-prep-panel-${activeTab}`}
              aria-labelledby={`exam-prep-tab-${activeTab}`}
              initial={
                !hasSwitchedRef.current
                  ? false
                  : shouldReduceMotion
                    ? { opacity: 0.9 }
                    : { opacity: 0.94, y: 10, scale: 0.992 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{
                duration: shouldReduceMotion ? 0.15 : 0.32,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="relative z-10 min-w-0 bg-[var(--bg-primary)] pt-2"
            >
              <DocumentUnmask mode={hasSwitchedRef.current ? "mount" : "view"}>
                {activeTab === "blueprint" && (
                  <BlueprintPanel
                    groupId={groupId}
                    isCreator={isLoungeOwner}
                    currentUserId={currentUserId}
                  />
                )}
                {activeTab === "bullet" && (
                  <BulletGamePanel
                    groupId={groupId}
                    isCreator={isLoungeOwner}
                    currentUserId={currentUserId}
                  />
                )}
                {activeTab === "acronym" && (
                  <AcronymGamePanel
                    groupId={groupId}
                    isCreator={isLoungeOwner}
                    currentUserId={currentUserId}
                  />
                )}
                {activeTab === "challenges" && (
                  <ChallengesPanel
                    groupId={groupId}
                    isCreator={isLoungeOwner}
                    currentUserId={currentUserId}
                  />
                )}
              </DocumentUnmask>
            </motion.section>
          </div>
        </div>
      </main>
    </RouteTransition>
  );
}
