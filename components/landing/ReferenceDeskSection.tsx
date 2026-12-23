"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  FileText,
  FileSpreadsheet,
  Download,
  Settings,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

export function ReferenceDeskSection() {
  const deskItems = [
    { label: "Primary documents", count: "2 active", icon: FileText },
    { label: "Working notes", count: "2 items", icon: FileSpreadsheet },
  ];

  return (
    <section
      id="workspace"
      className="py-20 md:py-28 bg-transparent border-t border-[var(--border-hairline)] overflow-x-clip"
    >
      <div className="max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 xl:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
          {/* Left Column: Descriptive text and feature bullets (capped at 2) */}
          <div className="lg:col-span-6 min-w-0">
            <h2 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.12] tracking-[-0.015em] font-normal text-[var(--text-primary)] mb-5 break-words min-w-0 text-balance">
              Built for real study, not endless chat
            </h2>
            <p className="font-sans text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed mb-8">
              Every study group includes a shared workspace with your reading
              materials, working notes, and meeting records kept organized
              across the entire semester.
            </p>

            {/* Feature Bullets (capped at 2 items) */}
            <div className="space-y-5 mb-10">
              <div className="flex items-start gap-4">
                <div className="p-2 rounded-[6px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] mt-0.5 shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-sans text-sm leading-snug font-medium text-[var(--text-primary)]">
                    Shared reading documents
                  </h4>
                  <p className="font-sans text-sm text-[var(--text-secondary)] leading-relaxed">
                    Read, annotate, and highlight PDFs and Markdown notes
                    side-by-side with peers.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="p-2 rounded-[6px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] mt-0.5 shrink-0">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-sans text-sm leading-snug font-medium text-[var(--text-primary)]">
                    Meeting records and transcripts
                  </h4>
                  <p className="font-sans text-sm text-[var(--text-secondary)] leading-relaxed">
                    Live discussion transcripts and session summaries saved
                    directly to your workspace.
                  </p>
                </div>
              </div>
            </div>

            <Link
              href="/lounges"
              className="inline-flex rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
            >
              <Button variant="secondary" size="md" className="magnetic-cta">
                Open study workspace
              </Button>
            </Link>
          </div>

          {/* Right Column: Reference Desk Component Preview (capped at 2 items) */}
          <motion.div
            initial={{ opacity: 0, x: 12 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="lg:col-span-6 min-w-0"
          >
            <div className="bg-[var(--bg-elevated)] rounded-[12px] border border-[var(--border-hairline)] p-6 sm:p-8">
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-[6px] bg-[var(--bg-overlay)] border border-[var(--border-hairline)] flex items-center justify-center font-mono text-xs font-medium text-[var(--text-primary)] shrink-0">
                    SG+
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-serif text-xl sm:text-2xl leading-[1.25] tracking-[-0.01em] font-normal text-[var(--text-primary)]">
                      Group library and files
                    </h3>
                    <p className="font-mono text-xs text-[var(--text-secondary)]">
                      Phil 302 workspace
                    </p>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[var(--bg-overlay)] border border-[var(--border-hairline)] font-sans text-xs font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0">
                  <Plus className="w-3.5 h-3.5 shrink-0" /> New note
                </span>
              </div>

              {/* Items List (capped at 2 items) */}
              <div className="divide-y divide-[var(--border-hairline)] my-2">
                {deskItems.map((item) => (
                  <div
                    key={item.label}
                    className="py-4 flex items-center justify-between gap-3 group hover:bg-[var(--bg-overlay)]/40 px-2 rounded-[6px] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <item.icon className="w-4 h-4 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
                      <span className="font-sans text-sm font-medium text-[var(--text-primary)]">
                        {item.label}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap shrink-0">
                      {item.count}
                    </span>
                  </div>
                ))}
              </div>

              {/* Desk Footer Actions */}
              <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs font-sans text-[var(--text-secondary)]">
                <button
                  type="button"
                  className="flex items-center gap-2 hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--text-primary)] shrink-0" />
                  Export files
                </button>
                <button
                  type="button"
                  className="flex items-center gap-2 hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  <Settings className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                  Group settings
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
