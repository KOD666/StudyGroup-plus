"use client";

import React from "react";
import { motion } from "framer-motion";
import { BookOpen, Video } from "lucide-react";
import { MagneticSkew } from "@/components/motion/MagneticSkew";
import { CardSpotlight } from "@/components/motion/CardSpotlight";

export function ArchitectureSection() {
  const pillars = [
    {
      num: "01",
      category: "Document persistence",
      title: "Saved notes and documents",
      description:
        "When your video call ends, your work remains. Shared documents, margin notes, and highlighted text stay saved in your group library across the entire term.",
      statusLabel: "Library status",
      statusValue: "Persistent across all sessions",
      icon: BookOpen,
    },
    {
      num: "02",
      category: "Built-in presence",
      title: "Inline video and voice",
      description:
        "Move seamlessly between quiet solo reading and spontaneous group discussion without generating meeting links or opening separate video apps.",
      statusLabel: "Room audio",
      statusValue: "Low-latency LiveKit audio and video",
      icon: Video,
    },
  ];

  return (
    <section
      id="features"
      className="py-20 md:py-28 border-t border-[var(--border-hairline)] bg-transparent relative overflow-x-clip"
    >
      <div className="max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 xl:px-12">
        {/* Section Header */}
        <div className="max-w-3xl mb-16">
          <h2 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.12] tracking-[-0.015em] font-normal text-[var(--text-primary)] mb-4 break-words min-w-0 text-balance">
            How StudyGroup+ works
          </h2>
          <p className="font-sans text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed">
            Designed for deep focus, shared documents, and effortless group
            collaboration without the friction of disconnected tools.
          </p>
        </div>

        {/* 2 Columns Grid with MagneticSkew & CardSpotlight */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
          {pillars.map((item, index) => (
            <motion.div
              key={item.num}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-50px" }}
              transition={{
                duration: 0.35,
                delay: index * 0.08,
                ease: [0.16, 1, 0.3, 1],
              }}
            >
              <MagneticSkew
                transformFactor={0.06}
                rotateFactor={0.04}
                shouldRotate={true}
                className="h-full"
              >
                <CardSpotlight
                  glowColor="var(--accent-warm-wash)"
                  borderColor="color-mix(in srgb, var(--accent-warm) 30%, transparent)"
                  className="h-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 sm:p-8 flex flex-col justify-between transition-colors duration-300 hover:border-[var(--border-hover)]"
                >
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                        {item.num} / {item.category}
                      </span>
                      <item.icon className="w-5 h-5 text-[var(--text-primary)] shrink-0" />
                    </div>

                    <h3 className="font-serif text-xl sm:text-2xl leading-[1.25] tracking-[-0.01em] font-normal text-[var(--text-primary)] mb-3">
                      {item.title}
                    </h3>

                    <p className="font-sans text-sm leading-relaxed text-[var(--text-secondary)] mb-8">
                      {item.description}
                    </p>
                  </div>

                  <div className="p-4 bg-[var(--bg-inset)] rounded-[8px]">
                    <span className="block font-sans text-[0.6875rem] font-medium text-[var(--text-secondary)] mb-0.5">
                      {item.statusLabel}
                    </span>
                    <span className="font-sans text-xs font-medium text-[var(--text-primary)]">
                      {item.statusValue}
                    </span>
                  </div>
                </CardSpotlight>
              </MagneticSkew>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
