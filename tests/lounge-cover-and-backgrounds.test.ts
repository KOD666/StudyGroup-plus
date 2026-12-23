import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BACKGROUND_META,
  BACKGROUND_STYLES,
  COVER_META,
  COVER_STYLES,
  DEFAULT_BACKGROUND_STYLE,
  DEFAULT_COVER_STYLE,
} from "@/lib/theme-options";
import {
  LoungeCover,
  extractInitial,
  seedFromName,
} from "@/components/lounges/LoungeCover";

describe("seedFromName", () => {
  it("is deterministic for identical names", () => {
    const names = [
      "Linear Algebra",
      "Organic Chemistry",
      "数学ゼミ",
      "Математика 101",
      "🔬 Molecular Bio",
      "A".repeat(400),
      "",
    ];
    for (const name of names) {
      expect(seedFromName(name)).toBe(seedFromName(name));
    }
  });

  it("normalizes surrounding whitespace consistently and handles empty strings", () => {
    expect(seedFromName("Calculus")).toBe(seedFromName("  Calculus  "));
    expect(seedFromName("")).toBe(seedFromName("   "));
    const emptySeed = seedFromName("");
    expect(Number.isInteger(emptySeed)).toBe(true);
    expect(emptySeed).toBeGreaterThanOrEqual(0);
    expect(emptySeed).toBeLessThanOrEqual(0xffffffff);
  });

  it("produces distinct seeds for distinct names including emoji and Unicode", () => {
    const samples = [
      "Physics I",
      "Physics II",
      "Biology",
      "数学",
      "物理",
      "Математика",
      "الرياضيات",
      "🔬 Lab",
      "📚 Lab",
      `${"LongStudyGroup".repeat(30)}-A`,
      `${"LongStudyGroup".repeat(30)}-B`,
    ];
    const seeds = new Set(samples.map(seedFromName));
    expect(seeds.size).toBe(samples.length);
  });
});

describe("extractInitial", () => {
  it("extracts and uppercases standard Latin initials", () => {
    expect(extractInitial("physics")).toBe("P");
    expect(extractInitial("  organic chemistry")).toBe("O");
    expect(extractInitial("Calculus")).toBe("C");
  });

  it("handles empty, whitespace, long, non-Latin, and emoji names safely", () => {
    expect(extractInitial("")).toBe("S");
    expect(extractInitial("   \t\n  ")).toBe("S");
    expect(extractInitial("écologie")).toBe("É");
    expect(extractInitial("数学研究")).toBe("数");
    expect(extractInitial("алгебра")).toBe("А");
    expect(extractInitial("الفيزياء")).toBe("ا");
    expect(extractInitial("🔬 Molecular Bio")).toBe("🔬");
    expect(extractInitial("🚀".repeat(50))).toBe("🚀");
    expect(extractInitial("quantum".repeat(100))).toBe("Q");
  });
});

describe("LoungeCover", () => {
  const allowedCssVars = new Set([
    "--bg-inset",
    "--bg-elevated",
    "--text-primary",
    "--text-secondary",
    "--border-hairline",
    "--accent-warm",
    "--font-display",
  ]);

  it("handles every COVER_STYLES entry deterministically with accessible responsive SVG", () => {
    expect(COVER_STYLES).toContain(DEFAULT_COVER_STYLE);
    expect(DEFAULT_COVER_STYLE).toBe("punch-card");

    for (const style of COVER_STYLES) {
      expect(COVER_META[style]).toBeDefined();
      expect(COVER_META[style].label.length).toBeGreaterThan(0);

      const first = renderToStaticMarkup(
        React.createElement(LoungeCover, { name: "Thermodynamics", style })
      );
      const second = renderToStaticMarkup(
        React.createElement(LoungeCover, { name: "Thermodynamics", style })
      );
      const other = renderToStaticMarkup(
        React.createElement(LoungeCover, { name: "Medieval History", style })
      );

      expect(first).toBe(second);
      expect(first).not.toBe(other);
      expect(first).toContain("<svg");
      expect(first).toContain('aria-hidden="true"');
      expect(first).toContain('preserveAspectRatio="xMidYMid slice"');
      expect(first).toContain('viewBox="0 0 320 96"');
      expect(first).toContain(`data-cover-style="${style}"`);
      expect(first).not.toContain("<canvas");
      expect(first).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(first).not.toContain("box-shadow");
      expect(first).not.toContain("drop-shadow");

      const vars = Array.from(first.matchAll(/var\((--[a-z-]+)\)/g)).map(
        (m) => m[1]
      );
      for (const cssVar of vars) {
        expect(allowedCssVars.has(cssVar ?? "")).toBe(true);
      }
    }
  });

  it("falls back to DEFAULT_COVER_STYLE for invalid or missing styles", () => {
    const fallback = renderToStaticMarkup(
      React.createElement(LoungeCover, { name: "Seminar", style: undefined })
    );
    const invalid = renderToStaticMarkup(
      React.createElement(LoungeCover, { name: "Seminar", style: "unknown-art" })
    );
    const explicit = renderToStaticMarkup(
      React.createElement(LoungeCover, {
        name: "Seminar",
        style: DEFAULT_COVER_STYLE,
      })
    );

    expect(fallback).toBe(explicit);
    expect(invalid).toBe(explicit);
  });

  it("renders empty, very long, emoji, and non-Latin Unicode names safely", () => {
    const edgeNames = [
      "",
      "   ",
      "A".repeat(500),
      "🧪🔬 Quantum Lab",
      "日本語の勉強会",
      "Физика и астрономия",
      "دروس الرياضيات",
    ];
    for (const name of edgeNames) {
      for (const style of COVER_STYLES) {
        const html = renderToStaticMarkup(
          React.createElement(LoungeCover, { name, style })
        );
        expect(html).toContain("<svg");
        expect(html).toContain(`data-cover-style="${style}"`);
      }
    }
  });
});

describe("BACKGROUND_STYLES registry metadata", () => {
  it("registers every BACKGROUND_STYLES entry in BACKGROUND_META with no orphans", () => {
    expect(BACKGROUND_STYLES).toContain(DEFAULT_BACKGROUND_STYLE);

    const validGroups = new Set(["Default", "Lab", "Atelier"]);
    for (const style of BACKGROUND_STYLES) {
      const meta = BACKGROUND_META[style];
      expect(meta, `Missing BACKGROUND_META for ${style}`).toBeDefined();
      expect(meta.label.trim().length).toBeGreaterThan(0);
      expect(meta.description.trim().length).toBeGreaterThan(0);
      expect(validGroups.has(meta.group)).toBe(true);
    }

    expect(Object.keys(BACKGROUND_META).sort()).toEqual(
      [...BACKGROUND_STYLES].sort()
    );
  });
});
