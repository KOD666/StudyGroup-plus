"use client";

import React from "react";
import Link from "next/link";
import { StudyGroupLogo } from "@/components/icons/StudyGroupLogo";

export function LandingFooter() {
  return (
    <footer className="bg-[var(--bg-inset)] text-[var(--text-secondary)] border-t border-[var(--border-hairline)] font-sans">
      <div className="max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 xl:px-12 py-14 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 pb-12 border-b border-[var(--border-hairline)]">
          {/* Brand Atelier Column */}
          <div className="lg:col-span-6 space-y-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 font-serif text-2xl font-normal tracking-tight text-[var(--text-primary)] hover:opacity-80 transition-opacity rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
            >
              <StudyGroupLogo
                size={24}
                className="text-[var(--text-primary)] shrink-0"
              />
              <span>
                StudyGroup<span className="font-normal opacity-60">+</span>
              </span>
            </Link>
            <p className="font-sans text-sm text-[var(--text-secondary)] leading-relaxed max-w-md">
              A collaborative study workspace where video meetings live directly
              inside your shared reading documents, notes, and group archives.
            </p>
          </div>

          {/* Navigation Column (capped at 2 real links) */}
          <div className="lg:col-span-3 space-y-3">
            <h4 className="font-sans text-xs font-medium text-[var(--text-primary)]">
              Navigation
            </h4>
            <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
              <li>
                <Link
                  href="/lounges"
                  className="hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  Study groups dashboard
                </Link>
              </li>
              <li>
                <Link
                  href="/"
                  className="hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  Home and overview
                </Link>
              </li>
            </ul>
          </div>

          {/* Account Column (capped at 2 real links) */}
          <div className="lg:col-span-3 space-y-3">
            <h4 className="font-sans text-xs font-medium text-[var(--text-primary)]">
              Account
            </h4>
            <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
              <li>
                <Link
                  href="/profile"
                  className="hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  Profile and account settings
                </Link>
              </li>
              <li>
                <Link
                  href="/sign-in"
                  className="hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                >
                  Sign in
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Legal & Status Bottom Bar (only real links and facts) */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-sans text-[var(--text-secondary)]">
          <p>
            © 2026 StudyGroup+. Built with Next.js, Neon PostgreSQL, LiveKit,
            and Clerk.
          </p>
          <div className="flex items-center gap-6 text-xs">
            <Link
              href="/lounges"
              className="hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
            >
              Go to dashboard
            </Link>
            <a
              href="#"
              className="hover:text-[var(--text-primary)] transition-colors rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
            >
              Back to top
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
