import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Next.js uses automatic JSX runtime while Vitest uses classic JSX transform for app/layout.tsx
(globalThis as unknown as { React: typeof React }).React = React;

const mockState = vi.hoisted(() => ({
  requestHeaders: new Headers(),
  clerkProviderProps: [] as Array<Record<string, unknown>>,
}));

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (
    handler: (
      auth: () => Promise<Record<string, unknown>>,
      req: NextRequest
    ) => Promise<Response>
  ) => {
    return (req: NextRequest) => handler(async () => ({}), req);
  },
}));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isLoaded: false, isSignedIn: false }),
  ClerkProvider: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
    [key: string]: unknown;
  }) => {
    mockState.clerkProviderProps.push(props);
    return React.createElement(
      "div",
      {
        "data-clerk-provider": "true",
        "data-dynamic": String(Boolean(props.dynamic)),
      },
      children
    );
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => mockState.requestHeaders),
}));

vi.mock("next/font/google", () => ({
  Newsreader: () => ({ variable: "--font-newsreader" }),
  Inter: () => ({ variable: "--font-inter" }),
  JetBrains_Mono: () => ({ variable: "--font-jetbrains-mono" }),
}));

vi.mock("@/app/globals.css", () => ({}));

vi.mock("@/components/theme/ThemeProvider", () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

vi.mock("@/components/motion/CustomCursor", () => ({
  CustomCursor: () => null,
}));

vi.mock("@/components/motion/SmoothScroll", () => ({
  SmoothScrollProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

vi.mock("@/components/ui/Toaster", () => ({
  Toaster: () => null,
}));

function getDirective(csp: string, name: string): string {
  return (
    csp
      .split(";")
      .map((part) => part.trim())
      .find((part) => part === name || part.startsWith(`${name} `)) ?? ""
  );
}

describe("CSP nonce architecture (S7 / F5)", () => {
  beforeEach(() => {
    mockState.requestHeaders = new Headers();
    mockState.clerkProviderProps = [];
  });

  describe("lib/csp helpers", () => {
    it("generates unique base64 cryptographic nonces matching Next.js regex", async () => {
      const { generateCspNonce } = await import("@/lib/csp");
      const n1 = generateCspNonce();
      const n2 = generateCspNonce();

      expect(n1).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
      expect(n2).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
      expect(n1.length).toBeGreaterThanOrEqual(16);
      expect(n1).not.toBe(n2);
    });

    it("builds a script-src policy with nonce + strict-dynamic and without unsafe-inline", async () => {
      const { buildCspHeader } = await import("@/lib/csp");
      const csp = buildCspHeader({ nonce: "dGVzdC1ub25jZS0xMjM=", isDev: false });

      const scriptSrc = getDirective(csp, "script-src");
      const styleSrc = getDirective(csp, "style-src");

      expect(scriptSrc).toContain("'nonce-dGVzdC1ub25jZS0xMjM='");
      expect(scriptSrc).toContain("'strict-dynamic'");
      expect(scriptSrc).not.toContain("'unsafe-inline'");
      expect(scriptSrc).not.toContain("'unsafe-eval'");
      expect(scriptSrc).toContain("'wasm-unsafe-eval'");

      // Inline styles remain permitted for React/Excalidraw/Framer Motion/Clerk
      expect(styleSrc).toContain("'unsafe-inline'");
      expect(getDirective(csp, "object-src")).toBe("object-src 'none'");
      expect(getDirective(csp, "frame-ancestors")).toBe("frame-ancestors 'self'");
      expect(getDirective(csp, "base-uri")).toBe("base-uri 'self'");
    });

    it("only includes unsafe-eval in script-src when isDev is true", async () => {
      const { buildCspHeader } = await import("@/lib/csp");
      const devCsp = buildCspHeader({ nonce: "YWJjZGVm", isDev: true });
      const prodCsp = buildCspHeader({ nonce: "YWJjZGVm", isDev: false });

      expect(getDirective(devCsp, "script-src")).toContain("'unsafe-eval'");
      expect(getDirective(prodCsp, "script-src")).not.toContain("'unsafe-eval'");
    });

    it("rejects malformed nonces to prevent CSP header injection", async () => {
      const { buildCspHeader } = await import("@/lib/csp");
      expect(() =>
        buildCspHeader({ nonce: "abc'; script-src 'unsafe-inline" })
      ).toThrow();
      expect(() => buildCspHeader({ nonce: "" })).toThrow();
    });
  });

  describe("middleware.ts", () => {
    it("sets per-request CSP nonce on response and forwards x-nonce + CSP on request headers", async () => {
      const { default: middleware } = await import("@/middleware");
      const invoke = middleware as unknown as (req: NextRequest) => Promise<Response>;

      const res1 = await invoke(new NextRequest("http://localhost:3000/dashboard"));
      const res2 = await invoke(new NextRequest("http://localhost:3000/lounges"));

      const csp1 = res1.headers.get("Content-Security-Policy") ?? "";
      const csp2 = res2.headers.get("Content-Security-Policy") ?? "";
      const nonce1 = res1.headers.get("x-middleware-request-x-nonce") ?? "";
      const nonce2 = res2.headers.get("x-middleware-request-x-nonce") ?? "";
      const reqCsp1 = res1.headers.get("x-middleware-request-content-security-policy") ?? "";
      const overrideHeaders = res1.headers.get("x-middleware-override-headers") ?? "";

      expect(nonce1).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
      expect(nonce2).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
      expect(nonce1).not.toBe(nonce2);

      const scriptSrc1 = getDirective(csp1, "script-src");
      expect(scriptSrc1).toContain(`'nonce-${nonce1}'`);
      expect(scriptSrc1).toContain("'strict-dynamic'");
      expect(scriptSrc1).not.toContain("'unsafe-inline'");
      expect(getDirective(csp2, "script-src")).toContain(`'nonce-${nonce2}'`);

      expect(reqCsp1).toBe(csp1);
      expect(overrideHeaders.toLowerCase()).toContain("x-nonce");
      expect(overrideHeaders.toLowerCase()).toContain("content-security-policy");
    });

    it("does not overwrite API responses with page CSP", async () => {
      const { default: middleware } = await import("@/middleware");
      const invoke = middleware as unknown as (req: NextRequest) => Promise<Response>;

      const res = await invoke(
        new NextRequest("http://localhost:3000/api/storage/download?key=assets/a.pdf")
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Security-Policy")).toBeNull();
    });

    it("preserves CSRF origin and sec-fetch-site checks on state-changing API routes", async () => {
      const { default: middleware } = await import("@/middleware");
      const invoke = middleware as unknown as (req: NextRequest) => Promise<Response>;

      const crossSiteRes = await invoke(
        new NextRequest("http://localhost:3000/api/groups", {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site" },
        })
      );
      expect(crossSiteRes.status).toBe(403);

      const evilOriginRes = await invoke(
        new NextRequest("http://localhost:3000/api/groups", {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            origin: "https://evil.example",
          },
        })
      );
      expect(evilOriginRes.status).toBe(403);

      const validOriginRes = await invoke(
        new NextRequest("http://localhost:3000/api/groups", {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            origin: "http://localhost:3000",
          },
        })
      );
      expect(validOriginRes.status).toBe(200);
    });
  });

  describe("app/layout.tsx", () => {
    it("reads x-nonce from headers() and passes it to ClerkProvider and the theme script", async () => {
      mockState.requestHeaders.set("x-nonce", "cmVxdWVzdC1ub25jZS0x");
      const { default: RootLayout } = await import("@/app/layout");

      const element = await RootLayout({
        children: React.createElement("main", null, "Content"),
      });
      const html = renderToStaticMarkup(element);

      expect(mockState.clerkProviderProps).toHaveLength(1);
      const props = mockState.clerkProviderProps[0]!;
      expect(props.dynamic).toBe(true);
      expect(props.nonce).toBe("cmVxdWVzdC1ub25jZS0x");
      expect(html).toContain('<script nonce="cmVxdWVzdC1ub25jZS0x">');
    });

    it("handles missing x-nonce gracefully without emitting an empty nonce attribute", async () => {
      const { default: RootLayout } = await import("@/app/layout");

      const element = await RootLayout({
        children: React.createElement("main", null, "Content"),
      });
      const html = renderToStaticMarkup(element);

      expect(mockState.clerkProviderProps).toHaveLength(1);
      const props = mockState.clerkProviderProps[0]!;
      expect(props.dynamic).toBe(true);
      expect(props.nonce).toBeUndefined();
      expect(html).not.toContain('nonce=""');
      expect(html).toContain("<script>");
    });
  });

  describe("next.config.ts", () => {
    it("removes static unsafe-inline script CSP while preserving other security and CORS headers", async () => {
      const { default: nextConfig } = await import("@/next.config");
      const headerRules = await nextConfig.headers?.();

      expect(headerRules).toBeDefined();
      const globalRule = headerRules?.find((r) => r.source === "/(.*)");
      const bgRule = headerRules?.find((r) => r.source === "/backgrounds/(.*)");

      expect(globalRule).toBeDefined();
      const globalKeys = globalRule!.headers.map((h) => h.key);
      expect(globalKeys).not.toContain("Content-Security-Policy");
      expect(globalKeys).toContain("Strict-Transport-Security");
      expect(globalKeys).toContain("Referrer-Policy");
      expect(globalKeys).toContain("X-Frame-Options");
      expect(globalKeys).toContain("X-Content-Type-Options");
      expect(globalKeys).toContain("Permissions-Policy");

      expect(bgRule).toBeDefined();
      expect(bgRule!.headers).toEqual(
        expect.arrayContaining([
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ])
      );
    });
  });
});
