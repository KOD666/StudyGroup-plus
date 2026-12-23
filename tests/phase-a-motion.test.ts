import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const motionValueStub = (initial = 0) => ({
  get: () => initial,
  on: () => () => {},
});

const MOTION_ONLY_PROPS = new Set([
  "initial",
  "animate",
  "exit",
  "transition",
  "whileInView",
  "whileTap",
  "viewport",
]);

vi.mock("framer-motion", () => {
  const createEl = (tag: string) => {
    const MotionStub = ({
      children,
      style,
      ...rest
    }: Record<string, unknown> & {
      children?: React.ReactNode;
      style?: Record<string, unknown>;
    }) => {
      const cleanProps: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(rest)) {
        if (!MOTION_ONLY_PROPS.has(key)) {
          cleanProps[key] = value;
        }
      }
      const cleanStyle: Record<string, string | number> = {};
      if (style && typeof style === "object") {
        for (const [key, value] of Object.entries(style)) {
          if (typeof value === "string" || typeof value === "number") {
            cleanStyle[key] = value;
          }
        }
      }
      if (Object.keys(cleanStyle).length > 0) {
        cleanProps.style = cleanStyle;
      }
      return React.createElement(tag, cleanProps, children);
    };
    MotionStub.displayName = `motion.${tag}`;
    return MotionStub;
  };

  return {
    animate: () => ({ stop: vi.fn() }),
    motion: {
      div: createEl("div"),
      section: createEl("section"),
      article: createEl("article"),
    },
    useInView: () => true,
    useMotionValueEvent: vi.fn(),
    useReducedMotion: () => false,
    useScroll: () => ({ scrollYProgress: motionValueStub(0) }),
    useTransform: () => motionValueStub(1),
  };
});

import { ScrollStorySection } from "@/components/landing/ScrollStorySection";
import {
  DocumentUnmask,
  type DocumentUnmaskProps,
} from "@/components/motion/DocumentUnmask";
import {
  RouteTransition,
  type RouteTransitionProps,
} from "@/components/motion/RouteTransition";

const DocumentUnmaskAny = DocumentUnmask as React.ComponentType<
  Omit<DocumentUnmaskProps, "children">
>;
const RouteTransitionAny = RouteTransition as React.ComponentType<
  Omit<RouteTransitionProps, "children">
>;

describe("Phase A motion components (A3 & A4)", () => {
  it("ScrollStorySection renders all 3 story steps visibly without JS", () => {
    const html = renderToStaticMarkup(React.createElement(ScrollStorySection));

    expect(html).toContain("Gather notes");
    expect(html).toContain("Study together");
    expect(html).toContain("Practice &amp; verify");
    expect(html).toContain("var(--accent-warm)");
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("overflow-x-clip");
    expect(html).not.toContain("opacity:0");
    expect(html).not.toContain("display:none");
  });

  it("DocumentUnmask renders children cleanly with pointer-events-auto and SSR visibility", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        DocumentUnmaskAny,
        { direction: "up" },
        React.createElement("p", null, "Readable study note")
      )
    );

    expect(html).toContain("Readable study note");
    expect(html).toContain("pointer-events-auto");
    expect(html).not.toContain("inset(0% 0% 100% 0%)");
    expect(html).not.toContain("opacity:0");
  });

  it("RouteTransition renders children and a pointer-events-none paper route curtain", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        RouteTransitionAny,
        { className: "bg-[var(--bg-primary)]" },
        React.createElement("main", null, "Lounge content")
      )
    );

    expect(html).toContain("Lounge content");
    expect(html).toContain("data-route-curtain");
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("origin-top");
    expect(html).toContain("scaleY(0)");
  });
});
