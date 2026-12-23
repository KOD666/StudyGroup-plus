"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  Timer,
  BookOpen,
  HelpCircle,
  CheckCircle2,
  Highlighter,
  Flame,
  ShieldCheck,
  FolderSync,
  Contrast,
} from "lucide-react";

export function TestimonialSection() {
  const modes = [
    {
      num: "01",
      badge: "Pomodoro & co-working",
      title: "Synchronized focus sprints",
      description:
        "Run timed 25-minute focus sprints or 50-minute deep work cycles with gentle audio chimes. Keep each other accountable in quiet library-style presence without camera fatigue.",
      icon: Timer,
      visual: (
        <div className="p-4 bg-[var(--bg-inset)] rounded-[8px] space-y-3 font-sans">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-[6px] bg-[var(--bg-overlay)] text-[var(--text-primary)] shrink-0">
                <Timer className="w-4 h-4" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-lg font-medium tabular-nums text-[var(--text-primary)]">
                  25:00
                </span>
                <span className="text-[0.6875rem] font-sans text-[var(--text-secondary)]">
                  Focus
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 text-[0.6875rem] font-sans font-medium tabular-nums text-[var(--text-primary)] bg-[var(--bg-overlay)] px-2 py-0.5 rounded-[4px]">
              <Flame className="w-3 h-3 text-[var(--text-primary)] shrink-0" />
              <span>4 done</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[0.6875rem] font-sans text-center">
            <span className="p-1.5 bg-[var(--text-primary)] text-[var(--bg-primary)] font-medium rounded-[4px] tabular-nums">
              25m focus
            </span>
            <span className="p-1.5 bg-[var(--bg-elevated)] text-[var(--text-secondary)] rounded-[4px] tabular-nums">
              50m deep
            </span>
            <span className="p-1.5 bg-[var(--bg-elevated)] text-[var(--text-secondary)] rounded-[4px] tabular-nums">
              5m break
            </span>
          </div>

          <div className="flex items-center justify-between text-[0.6875rem] font-sans text-[var(--text-secondary)] pt-2 border-t border-[var(--border-hairline)]">
            <span>Harmonic chime active</span>
            <span className="font-mono">In sync</span>
          </div>
        </div>
      ),
    },
    {
      num: "02",
      badge: "PDFs & markdown",
      title: "Annotated document reader",
      description:
        "Open lecture slides, textbooks, and research papers edge-to-edge. Highlight passages across four distinct academic categories and build shared margins that stay saved all semester.",
      icon: BookOpen,
      visual: (
        <div className="p-4 bg-[var(--bg-inset)] rounded-[8px] space-y-3 font-sans">
          {/* Highlight Palette Preview */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] font-sans">
            <span className="font-medium text-[var(--text-secondary)]">
              Palette
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 bg-[var(--bg-overlay)] text-[var(--text-primary)] rounded-[4px] font-medium">
                Concept
              </span>
              <span className="px-2 py-0.5 bg-[var(--bg-overlay)] text-[var(--text-primary)] rounded-[4px] font-medium">
                Evidence
              </span>
              <span className="px-2 py-0.5 bg-[var(--bg-overlay)] text-[var(--text-primary)] rounded-[4px] font-medium">
                Exam note
              </span>
            </div>
          </div>

          <div className="p-3 bg-[var(--bg-elevated)] border-l-2 border-[var(--text-primary)] rounded-r-[4px]">
            <p className="font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
              &ldquo;Synaptic plasticity provides the neurobiological substrate
              for memory consolidation.&rdquo;
            </p>
          </div>

          <div className="flex items-center justify-between text-[0.6875rem] font-sans text-[var(--text-secondary)] pt-2 border-t border-[var(--border-hairline)]">
            <span className="flex items-center gap-1.5">
              <Highlighter className="w-3 h-3 text-[var(--text-primary)] shrink-0" />
              <span>4 categories</span>
            </span>
            <span className="font-mono tabular-nums">Page 84</span>
          </div>
        </div>
      ),
    },
    {
      num: "03",
      badge: "Problem sets & exams",
      title: "Question-to-todo checkout",
      description:
        "Paste past exam papers, study guides, or syllabus prompts. StudyGroup+ automatically parses each question into an actionable todo where you draft solutions and check them out as a team.",
      icon: HelpCircle,
      visual: (
        <div className="p-4 bg-[var(--bg-inset)] rounded-[8px] space-y-2 font-sans">
          <div className="flex items-center justify-between gap-2 text-[0.6875rem] font-sans">
            <span className="font-medium text-[var(--text-secondary)]">
              Problem set progress
            </span>
            <span className="font-medium font-mono tabular-nums text-[var(--text-primary)] bg-[var(--bg-overlay)] px-2 py-0.5 rounded-[4px]">
              3 of 4 completed
            </span>
          </div>

          {/* Mastered Question */}
          <div className="p-2.5 bg-[var(--bg-elevated)] rounded-[6px] flex items-center justify-between gap-2 text-xs opacity-70">
            <span className="font-sans text-xs text-[var(--text-secondary)] line-through truncate min-w-0">
              Derive Euler-Lagrange equations
            </span>
            <span className="text-[var(--text-primary)] font-sans text-[0.6875rem] font-medium flex items-center gap-1 shrink-0">
              <CheckCircle2 className="w-3 h-3 shrink-0" /> Done
            </span>
          </div>

          {/* Active Question */}
          <div className="p-2.5 bg-[var(--bg-elevated)] rounded-[6px] space-y-2">
            <span className="inline-block px-2 py-0.5 bg-[var(--bg-overlay)] text-[var(--text-primary)] rounded-[4px] text-[0.6875rem] font-sans font-medium">
              Question 4
            </span>
            <p className="font-sans text-xs font-normal text-[var(--text-primary)]">
              Explain the physical meaning of Hamiltonian action.
            </p>
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-[0.6875rem] font-sans text-[var(--text-secondary)]">
              <span className="text-[var(--text-primary)] font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 shrink-0" /> Check out question
              </span>
              <span>Solution saved</span>
            </div>
          </div>
        </div>
      ),
    },
  ];

  return (
    <section
      id="study-modes"
      className="py-20 sm:py-28 bg-[color-mix(in_srgb,var(--bg-inset)_72%,transparent)] border-y border-[var(--border-hairline)] relative overflow-x-clip"
    >
      <div className="max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 xl:px-12">
        {/* Section Header */}
        <div className="max-w-3xl mx-auto text-center mb-16">
          <motion.h2
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.12] tracking-[-0.015em] font-normal text-[var(--text-primary)] mb-5 break-words min-w-0 text-balance"
          >
            Three study modes. One distraction-free desk
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.25, delay: 0.05, ease: "easeOut" }}
            className="font-sans text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed"
          >
            Most study groups drown in a maze of video meeting links, buried
            Google Docs, and noisy chat apps. StudyGroup+ unites your reading,
            problem solving, and focus sprints in a unified academic workspace.
          </motion.p>
        </div>

        {/* 3 Study Modes Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 mb-16">
          {modes.map((mode, index) => (
            <motion.div
              key={mode.num}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{
                duration: 0.25,
                delay: index * 0.06,
                ease: "easeOut",
              }}
              className="bg-[var(--bg-elevated)] rounded-[12px] border border-[var(--border-hairline)] p-6 flex flex-col justify-between min-w-0"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                    Mode {mode.num}
                  </span>
                  <span className="font-sans text-[0.6875rem] font-medium text-[var(--text-secondary)] bg-[var(--bg-overlay)] px-2 py-0.5 rounded-[4px]">
                    {mode.badge}
                  </span>
                </div>

                <h3 className="font-serif text-xl sm:text-2xl leading-[1.25] tracking-[-0.01em] font-normal text-[var(--text-primary)] mb-3">
                  {mode.title}
                </h3>

                <p className="font-sans text-sm leading-relaxed text-[var(--text-secondary)] mb-6">
                  {mode.description}
                </p>
              </div>

              {/* Mode Visual Demonstration */}
              <div className="mt-2 pt-4 border-t border-[var(--border-hairline)]">
                {mode.visual}
              </div>
            </motion.div>
          ))}
        </div>

        {/* Academic Infrastructure Guarantee Bar */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.25, delay: 0.1 }}
          className="bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[12px] p-6 sm:p-8"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
            {/* Feature 1 */}
            <div className="flex items-start gap-4 pt-4 sm:pt-0 sm:pr-4">
              <div className="p-2 rounded-[6px] bg-[var(--bg-overlay)] text-[var(--text-primary)] shrink-0 mt-0.5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-sans text-sm leading-snug font-medium text-[var(--text-primary)] mb-1">
                  Browser-native
                </h4>
                <p className="font-sans text-xs text-[var(--text-secondary)] leading-relaxed">
                  WebRTC audio and video with native PDF canvas rendering. No
                  desktop clients or downloads required.
                </p>
              </div>
            </div>

            {/* Feature 2 */}
            <div className="flex items-start gap-4 pt-4 sm:pt-0 sm:px-6">
              <div className="p-2 rounded-[6px] bg-[var(--bg-overlay)] text-[var(--text-primary)] shrink-0 mt-0.5">
                <FolderSync className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-sans text-sm leading-snug font-medium text-[var(--text-primary)] mb-1">
                  Term-long persistence
                </h4>
                <p className="font-sans text-xs text-[var(--text-secondary)] leading-relaxed">
                  Every document, highlight, and checked-out question stays
                  organized in your group repository for finals.
                </p>
              </div>
            </div>

            {/* Feature 3 */}
            <div className="flex items-start gap-4 pt-4 sm:pt-0 sm:pl-6">
              <div className="p-2 rounded-[6px] bg-[var(--bg-overlay)] text-[var(--text-primary)] shrink-0 mt-0.5">
                <Contrast className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-sans text-sm leading-snug font-medium text-[var(--text-primary)] mb-1">
                  High-contrast reading surfaces
                </h4>
                <p className="font-sans text-xs text-[var(--text-secondary)] leading-relaxed">
                  High-contrast light and dark surfaces with editorial
                  typography designed for comfortable late-night study.
                </p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
