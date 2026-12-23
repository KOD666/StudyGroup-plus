import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navState = vi.hoisted(() => ({
  pathname: "/lounges/grp-1",
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navState.pathname,
  useRouter: () => ({ push: navState.push }),
  useParams: () => ({ groupId: "grp-1" }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    React.createElement("a", { href, ...props }, children),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({
      children,
      layoutId: _layoutId,
      transition: _transition,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & {
      layoutId?: string;
      transition?: unknown;
    }) => React.createElement("div", props, children),
    section: ({
      children,
      initial: _initial,
      animate: _animate,
      transition: _transition,
      ...props
    }: React.HTMLAttributes<HTMLElement> & {
      initial?: unknown;
      animate?: unknown;
      transition?: unknown;
    }) => React.createElement("section", props, children),
  },
  animate: vi.fn(() => ({ stop: vi.fn() })),
  useInView: () => true,
  useReducedMotion: () => true,
}));

vi.mock("@clerk/nextjs", () => ({
  useUser: () => ({ user: { id: "user-1" } }),
}));

vi.mock("@/components/layout/AppHeader", () => ({
  AppHeader: () => React.createElement("header", null, "AppHeader"),
}));

vi.mock("@/components/motion/RouteTransition", () => ({
  RouteTransition: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => React.createElement("div", { className }, children),
}));

vi.mock("@/components/exam-prep/blueprint/BlueprintPanel", () => ({
  BlueprintPanel: ({ groupId }: { groupId: string }) =>
    React.createElement("div", { "data-panel": "blueprint" }, groupId),
}));

vi.mock("@/components/exam-prep/bullet-game/BulletGamePanel", () => ({
  BulletGamePanel: ({ groupId }: { groupId: string }) =>
    React.createElement("div", { "data-panel": "bullet" }, groupId),
}));

vi.mock("@/components/exam-prep/acronym-game/AcronymGamePanel", () => ({
  AcronymGamePanel: ({ groupId }: { groupId: string }) =>
    React.createElement("div", { "data-panel": "acronym" }, groupId),
}));

vi.mock("@/components/exam-prep/challenges/ChallengesPanel", () => ({
  ChallengesPanel: ({ groupId }: { groupId: string }) =>
    React.createElement("div", { "data-panel": "challenges" }, groupId),
}));

import { LoungeSubNav } from "@/components/lounge/LoungeSubNav";

describe("LoungeSubNav Exam Prep navigation", () => {
  beforeEach(() => {
    navState.pathname = "/lounges/grp-1";
    navState.push.mockReset();
  });

  it("renders the Exam Prep tab link with the expected href", () => {
    const html = renderToStaticMarkup(
      React.createElement(LoungeSubNav, { groupId: "grp-1", memberCount: 3 })
    );

    expect(html).toContain('href="/lounges/grp-1/exam-prep"');
    expect(html).toContain("Exam Prep");
  });

  it("highlights Exam Prep as active when pathname is /lounges/[groupId]/exam-prep", () => {
    navState.pathname = "/lounges/grp-1/exam-prep";
    const html = renderToStaticMarkup(
      React.createElement(LoungeSubNav, { groupId: "grp-1", memberCount: 1 })
    );

    expect(html).toMatch(
      /<a[^>]*href="\/lounges\/grp-1\/exam-prep"[^>]*aria-current="page"[^>]*>/
    );
    expect(html).not.toMatch(
      /<a[^>]*href="\/lounges\/grp-1"[^>]*aria-current="page"[^>]*>/
    );
  });

  it("keeps Overview active when pathname is /lounges/[groupId]", () => {
    navState.pathname = "/lounges/grp-1";
    const html = renderToStaticMarkup(
      React.createElement(LoungeSubNav, { groupId: "grp-1", memberCount: 1 })
    );

    expect(html).toMatch(
      /<a[^>]*href="\/lounges\/grp-1"[^>]*aria-current="page"[^>]*>/
    );
    expect(html).not.toMatch(
      /<a[^>]*href="\/lounges\/grp-1\/exam-prep"[^>]*aria-current="page"[^>]*>/
    );
  });
});

describe("Exam Prep page module", () => {
  it("exports a valid default page component and renders monochrome sub-tabs", async () => {
    const mod = await import("@/app/lounges/[groupId]/exam-prep/page");
    expect(typeof mod.default).toBe("function");

    navState.pathname = "/lounges/grp-1/exam-prep";
    const html = renderToStaticMarkup(React.createElement(mod.default));

    expect(html).toContain("Exam Prep");
    expect(html).toContain("Pass Blueprint");
    expect(html).toContain("Bullet Game");
    expect(html).toContain("Acronym Game");
    expect(html).toContain("Peer Challenges");
    expect(html).toContain('data-panel="blueprint"');
  });
});
