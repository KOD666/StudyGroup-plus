"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Search, Bell, BookOpen, ArrowRight } from "lucide-react";
import { useAuth } from "@clerk/nextjs";
import { Button } from "@/components/ui/Button";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { StudyGroupLogo } from "@/components/icons/StudyGroupLogo";
import { CommandPalette } from "@/components/layout/CommandPalette";

export function LandingHeader() {
  const { isSignedIn } = useAuth();
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="w-full sticky top-0 z-50 bg-[var(--bg-primary)]/90 backdrop-blur-md border-b border-[var(--border-hairline)]">
      {/* Main Navigation Bar */}
      <div className="max-w-[1600px] mx-auto px-4 sm:px-8 lg:px-10 xl:px-12 h-16 flex items-center justify-between gap-3">
        {/* Logo */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2 group rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            <StudyGroupLogo
              size={24}
              className="text-[var(--text-primary)] group-hover:opacity-80 transition-opacity shrink-0"
            />
            <span className="font-serif text-xl sm:text-2xl font-normal tracking-tight text-[var(--text-primary)] group-hover:opacity-80 transition-opacity whitespace-nowrap">
              StudyGroup<span className="font-normal opacity-60">+</span>
            </span>
          </Link>
        </div>

        {/* Center Nav Links */}
        <nav className="hidden md:flex items-center space-x-8 text-sm font-sans text-[var(--text-secondary)]">
          <a
            href="#features"
            className="hover:text-[var(--text-primary)] transition-colors py-1 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            Features
          </a>
          <a
            href="#workspace"
            className="hover:text-[var(--text-primary)] transition-colors py-1 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            Workspace
          </a>
          <a
            href="#study-modes"
            className="hover:text-[var(--text-primary)] transition-colors py-1 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            Study modes
          </a>
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-2 sm:gap-3 whitespace-nowrap shrink-0">
          <button
            type="button"
            onClick={() => setIsPaletteOpen(true)}
            aria-label="Open command palette"
            className="hidden sm:inline-flex p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] rounded-[6px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Notifications"
            className="hidden sm:inline-flex p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] rounded-[6px] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
          >
            <Bell className="w-4 h-4" />
          </button>

          {/* Theme Toggle */}
          <ThemeToggle size="sm" />

          {isSignedIn ? (
            <Link
              href="/lounges"
              className="inline-flex rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
            >
              <Button
                variant="secondary"
                size="sm"
                icon={<BookOpen className="w-3.5 h-3.5" />}
              >
                Go to dashboard
              </Button>
            </Link>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/sign-in"
                className="hidden sm:inline-block rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
              >
                <Button variant="secondary" size="sm">
                  Sign in
                </Button>
              </Link>
              <Link
                href="/sign-up"
                className="inline-flex rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
              >
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<ArrowRight className="w-3.5 h-3.5" />}
                  iconPosition="right"
                >
                  Get started
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
      />
    </header>
  );
}
