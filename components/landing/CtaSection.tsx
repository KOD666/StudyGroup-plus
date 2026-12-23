"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { MagneticSkew } from "@/components/motion/MagneticSkew";
import { ArrowHover } from "@/components/motion/ArrowHover";

export function CtaSection() {
  return (
    <section className="py-24 sm:py-32 bg-[color-mix(in_srgb,var(--bg-inset)_72%,transparent)] border-t border-[var(--border-hairline)] relative overflow-x-clip">
      <div className="max-w-4xl mx-auto px-6 sm:px-8 text-center">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        >
          <h2 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.12] tracking-[-0.015em] font-normal text-[var(--text-primary)] mb-6 break-words min-w-0 text-balance">
            Start your study group in minutes
          </h2>

          <p className="font-sans text-base sm:text-lg text-[var(--text-secondary)] max-w-2xl mx-auto mb-10 leading-relaxed font-normal">
            No downloads or meeting links required. Just a permanent study space
            for your class, reading group, or research team.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <MagneticSkew transformFactor={0.15} rotateFactor={0.1}>
              <Link
                href="/sign-up"
                className="inline-flex rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
              >
                <Button
                  variant="primary"
                  size="lg"
                  className="px-8 magnetic-cta font-medium"
                >
                  Create a study group
                </Button>
              </Link>
            </MagneticSkew>
            <MagneticSkew transformFactor={0.12} rotateFactor={0.08}>
              <Link
                href="/sign-in"
                className="inline-flex rounded-[var(--radius-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
              >
                <Button
                  variant="secondary"
                  size="lg"
                  className="px-8 font-medium inline-flex items-center gap-2 group cursor-element"
                >
                  <span>Sign in to workspace</span>
                  <ArrowHover size={16} />
                </Button>
              </Link>
            </MagneticSkew>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
