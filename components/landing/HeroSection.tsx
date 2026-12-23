"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  HelpCircle,
  Highlighter,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MagneticSkew } from "@/components/motion/MagneticSkew";
import { ArrowHover } from "@/components/motion/ArrowHover";
import { CardSpotlight } from "@/components/motion/CardSpotlight";
import { HeroSculpture } from "@/components/motion/HeroSculpture";

export function HeroSection() {
  // Interactive preview states
  const [isTimerRunning, setIsTimerRunning] = useState(true);
  const [timerSeconds, setTimerSeconds] = useState(24 * 60 + 18);
  const [isQuestionCheckedOut, setIsQuestionCheckedOut] = useState(false);
  const [activeHighlight, setActiveHighlight] = useState<
    "all" | "concept" | "evidence" | "exam"
  >("all");

  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (isTimerRunning) {
      interval = setInterval(() => {
        setTimerSeconds((prev) => (prev > 1 ? prev - 1 : 25 * 60));
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isTimerRunning]);

  const mins = Math.floor(timerSeconds / 60);
  const secs = timerSeconds % 60;
  const timerFormatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  return (
    <section className="relative overflow-x-clip pt-10 pb-16 md:pt-14 md:pb-24 bg-transparent">
      {/* 3D Geometric Sculpture in Hero Background (ainsley.dev .home-three-d signature) */}
      <div className="pointer-events-none absolute -top-10 -right-16 md:right-4 lg:right-20 lg:top-4 w-72 sm:w-96 lg:w-[480px] opacity-35 lg:opacity-55 -z-10">
        <HeroSculpture />
      </div>

      <div className="max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 xl:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-start">
          {/* Left Column: Headline & Plain Intro */}
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 flex flex-col justify-center pt-2 min-w-0"
          >
            {/* Display Headline rendered immediately at opacity 1 for fast LCP */}
            <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.75rem] leading-[1.08] tracking-[-0.02em] text-[var(--text-primary)] font-normal mb-6 break-words min-w-0 text-balance">
              A quiet room for serious study. Where the call lives inside your
              work
            </h1>

            {/* Plain Language Subheading */}
            <p className="font-sans text-base sm:text-lg leading-relaxed text-[var(--text-secondary)] mb-8 max-w-xl font-normal">
              Video calls usually distract from actual studying.{" "}
              <strong className="font-medium text-[var(--text-primary)]">
                StudyGroup+
              </strong>{" "}
              embeds live audio and video directly inside shared reading
              documents, focus timers, question checkouts, and persistent
              archives.
            </p>

            {/* Actions with Magnetic Skew and ArrowHover */}
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 mb-12">
              <MagneticSkew transformFactor={0.16} rotateFactor={0.1}>
                <Link
                  href="/sign-up"
                  className="inline-flex rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  <Button
                    variant="primary"
                    size="lg"
                    className="px-8 magnetic-cta"
                  >
                    Create a study group
                  </Button>
                </Link>
              </MagneticSkew>
              <a
                href="#features"
                className="font-sans text-sm sm:text-base font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors inline-flex items-center gap-2 group cursor-element rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
              >
                <span>Learn how it works</span>
                <ArrowHover size={18} />
              </a>
            </div>

            {/* Truthful capability notes */}
            <div className="border-t border-[var(--border-hairline)] pt-5">
              <p className="font-sans text-xs font-medium text-[var(--text-secondary)] mb-3">
                Built into every study room
              </p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-sans text-[var(--text-primary)]">
                <span>Shared PDF reading</span>
                <span>Live voice and video</span>
                <span>Saved session notes</span>
              </div>
            </div>
          </motion.div>

          {/* Right Column: Live Interactive Study Studio Preview with CardSpotlight & MagneticSkew */}
          <motion.div
            initial={false}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 lg:pl-4 min-w-0"
          >
            <MagneticSkew
              transformFactor={0.04}
              rotateFactor={0.03}
              shouldRotate={true}
              className="w-full"
            >
              <CardSpotlight
                glowColor="var(--accent-warm-wash)"
                borderColor="color-mix(in srgb, var(--accent-warm) 30%, transparent)"
                className="rounded-[12px]"
              >
                <div className="bg-[var(--bg-elevated)] rounded-[12px] border border-[var(--border-hairline)] overflow-hidden font-sans">
                  {/* Preview Header */}
                  <div className="px-4 sm:px-5 py-3 bg-[var(--bg-inset)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-medium text-[var(--text-secondary)] truncate min-w-0">
                      Neuro 301: Synaptic mechanisms
                    </span>
                    <div className="flex items-center px-2 py-0.5 rounded-[4px] bg-[var(--bg-overlay)] border border-[var(--border-hairline)] text-[var(--text-primary)] text-[0.6875rem] font-sans font-medium whitespace-nowrap shrink-0 tabular-nums">
                      3 studying
                    </div>
                  </div>

                  {/* Interactive Top Tool Strip: Active Timer & Highlight Selector */}
                  <div className="px-4 sm:px-5 py-2 bg-[var(--bg-inset)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs">
                    {/* Active Focus Timer Pill (Interactive) */}
                    <div className="flex items-center gap-2 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[6px] px-2 py-1 text-[0.6875rem] text-[var(--text-primary)]">
                      <Timer
                        className={`w-3.5 h-3.5 shrink-0 ${isTimerRunning ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}
                      />
                      <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                        {timerFormatted}
                      </span>
                      <span className="text-[0.6875rem] text-[var(--text-secondary)] font-sans">
                        Focus
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsTimerRunning(!isTimerRunning)}
                        aria-label={
                          isTimerRunning ? "Pause timer" : "Start timer"
                        }
                        className="p-0.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
                        title={isTimerRunning ? "Pause timer" : "Start timer"}
                      >
                        {isTimerRunning ? (
                          <Pause className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3 fill-current" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTimerSeconds(25 * 60)}
                        aria-label="Reset timer to 25 minutes"
                        className="p-0.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
                        title="Reset to 25m"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Highlight Category Filters */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] font-sans">
                      <Highlighter className="w-3.5 h-3.5 text-[var(--text-secondary)] hidden sm:inline shrink-0" />
                      <button
                        type="button"
                        onClick={() =>
                          setActiveHighlight(
                            activeHighlight === "concept" ? "all" : "concept"
                          )
                        }
                        className={`px-2 py-0.5 rounded-[4px] border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] ${
                          activeHighlight === "concept" ||
                          activeHighlight === "all"
                            ? "bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-primary)]"
                            : "bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        Concept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveHighlight(
                            activeHighlight === "evidence" ? "all" : "evidence"
                          )
                        }
                        className={`px-2 py-0.5 rounded-[4px] border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] ${
                          activeHighlight === "evidence" ||
                          activeHighlight === "all"
                            ? "bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-primary)]"
                            : "bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        Evidence
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveHighlight(
                            activeHighlight === "exam" ? "all" : "exam"
                          )
                        }
                        className={`px-2 py-0.5 rounded-[4px] border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] ${
                          activeHighlight === "exam" ||
                          activeHighlight === "all"
                            ? "bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-primary)]"
                            : "bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        Exam note
                      </button>
                    </div>
                  </div>

                  {/* Workspace Content Canvas */}
                  <div className="p-5 sm:p-6 bg-[var(--bg-elevated)] space-y-5">
                    {/* Document Excerpt with Authentic Highlight Annotations */}
                    <div>
                      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border-hairline)] pb-2 mb-4">
                        <h3 className="font-serif text-lg sm:text-xl leading-snug font-normal text-[var(--text-primary)] min-w-0">
                          Ch. 4: Long-term potentiation and memory
                        </h3>
                        <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap shrink-0">
                          Pg 114
                        </span>
                      </div>

                      <p className="font-sans text-sm leading-relaxed text-[var(--text-secondary)] mb-4">
                        &ldquo;Long-term potentiation represents an enduring
                        enhancement in signal transmission. Under high-frequency
                        stimulation, post-synaptic depolarization{" "}
                        <mark className="bg-[var(--bg-overlay)] text-[var(--text-primary)] px-1.5 py-0.5 rounded-[2px] border-b border-[var(--text-primary)] font-mono text-xs">
                          expels the magnesium (Mg²⁺) ion block
                        </mark>{" "}
                        from NMDA receptors, allowing the influx of{" "}
                        <mark className="bg-[var(--bg-overlay)] text-[var(--text-primary)] px-1.5 py-0.5 rounded-[2px] border-b border-[var(--text-primary)] font-mono text-xs">
                          calcium ions (Ca²⁺)
                        </mark>{" "}
                        vital for structural synaptic remodeling.&rdquo;
                      </p>

                      {/* Shared Margin Note Callout */}
                      <div className="p-3 bg-[var(--bg-inset)] border-l-2 border-[var(--text-primary)] rounded-r-[8px]">
                        <div className="flex items-center justify-between gap-2 text-[0.6875rem] font-sans mb-1">
                          <span className="font-medium text-[var(--text-primary)]">
                            Shared margin note, Elena V. (2m ago)
                          </span>
                          <span className="font-mono text-[var(--text-secondary)] tabular-nums shrink-0">
                            Page 114
                          </span>
                        </div>
                        <p className="font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                          &ldquo;Crucial for Thursday&apos;s midterm: remember
                          CaMKII autophosphorylation sustains the potentiation
                          even after Ca²⁺ returns to basal levels.&rdquo;
                        </p>
                      </div>
                    </div>

                    {/* Study Tools: Question-to-Todo Checkout (Interactive) */}
                    <div className="p-4 bg-[var(--bg-inset)] rounded-[8px] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <HelpCircle className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                          <span className="font-sans font-medium text-[var(--text-primary)] text-xs">
                            Study tools: Problem set 4
                          </span>
                        </div>
                        <span className="text-[0.6875rem] font-mono tabular-nums text-[var(--text-secondary)] bg-[var(--bg-elevated)] px-2 py-0.5 rounded-[4px] border border-[var(--border-hairline)]">
                          {isQuestionCheckedOut
                            ? "2 of 2 completed"
                            : "1 of 2 completed"}
                        </span>
                      </div>

                      {/* Question Item 1: Already Checked Out */}
                      <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[6px] space-y-1 opacity-70">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] font-sans">
                          <span className="font-medium text-[var(--text-secondary)]">
                            Question 1
                          </span>
                          <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1 font-mono tabular-nums">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--text-primary)] shrink-0" />
                            Checked out at 14:12
                          </span>
                        </div>
                        <p className="font-sans text-xs text-[var(--text-secondary)] line-through">
                          What molecular mechanism relieves the Mg²⁺ blockade of
                          NMDA channels?
                        </p>
                      </div>

                      {/* Question Item 2: Active & Clickable Checkout */}
                      <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[6px] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[0.6875rem] font-sans">
                          <span className="px-2 py-0.5 rounded-[4px] bg-[var(--bg-overlay)] text-[var(--text-primary)] font-medium">
                            Question 2
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            Assigned to you
                          </span>
                        </div>

                        <p className="font-sans text-xs font-normal text-[var(--text-primary)] leading-snug">
                          Explain why APV selectively blocks LTP induction
                          without suppressing baseline synaptic transmission.
                        </p>

                        {/* Interactive Checkout Trigger */}
                        {isQuestionCheckedOut ? (
                          <div className="p-2 bg-[var(--bg-overlay)] border border-[var(--border-hairline)] rounded-[6px] flex items-center justify-between text-xs text-[var(--text-primary)]">
                            <div className="flex items-center gap-2 font-sans text-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--text-primary)] shrink-0" />
                              <span>Checked out just now</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsQuestionCheckedOut(false)}
                              className="text-xs font-sans text-[var(--text-secondary)] underline hover:text-[var(--text-primary)] rounded-[4px] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
                            >
                              Undo
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setIsQuestionCheckedOut(true)}
                            className="w-full py-2 px-3 bg-[var(--bg-primary)] hover:bg-[var(--bg-overlay)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-[6px] text-xs font-sans font-medium flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Check out question</span>
                          </button>
                        )}

                        <p className="text-[0.6875rem] text-[var(--text-secondary)] pt-1 border-t border-[var(--border-hairline)]">
                          Solution note: &ldquo;APV blocks NMDA receptors,
                          sparing AMPA baseline transmission.&rdquo;
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card Footer: Real-time Presence Strip */}
                  <div className="px-4 sm:px-5 py-3 bg-[var(--bg-inset)] border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs font-sans">
                    {/* Active Group Presence */}
                    <div className="flex items-center gap-3">
                      {/* Elena (Speaking) */}
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-[var(--text-primary)] text-[var(--bg-primary)] flex items-center justify-center text-[0.6875rem] font-medium">
                          EV
                        </div>
                        <div className="flex items-center gap-1.5 text-[0.6875rem] text-[var(--text-primary)] font-medium">
                          <span>Elena</span>
                          {/* Static audio level bars (no looping bounce) */}
                          <span
                            className="flex items-end gap-0.5 h-3"
                            aria-hidden="true"
                          >
                            <span className="w-0.5 h-1.5 bg-[var(--text-primary)] rounded-full" />
                            <span className="w-0.5 h-3 bg-[var(--text-primary)] rounded-full" />
                            <span className="w-0.5 h-2 bg-[var(--text-primary)] rounded-full" />
                          </span>
                        </div>
                      </div>

                      {/* David (Muted) */}
                      <div className="flex items-center gap-2 text-[0.6875rem] text-[var(--text-secondary)]">
                        <div className="w-6 h-6 rounded-full bg-[var(--bg-overlay)] border border-[var(--border-hairline)] text-[var(--text-secondary)] flex items-center justify-center text-[0.6875rem] font-medium">
                          DK
                        </div>
                        <span className="hidden sm:inline">David</span>
                      </div>

                      {/* You */}
                      <div className="flex items-center gap-2 text-[0.6875rem] text-[var(--text-primary)] font-medium">
                        <div className="w-6 h-6 rounded-full bg-[var(--bg-overlay)] border border-[var(--border-hairline)] text-[var(--text-primary)] flex items-center justify-center text-[0.6875rem] font-medium">
                          You
                        </div>
                        <span className="hidden sm:inline">Focused</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-[0.6875rem] font-medium text-[var(--text-secondary)]">
                      <Volume2 className="w-3.5 h-3.5 text-[var(--text-primary)] shrink-0" />
                      <span>Live library room</span>
                    </div>
                  </div>
                </div>
              </CardSpotlight>
            </MagneticSkew>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
