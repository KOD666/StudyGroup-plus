import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const STATE_CHANGING_METHODS = new Set(["POST", "PATCH", "DELETE", "PUT"]);

function getExpectedHosts(reqHost: string): Set<string> {
  const hosts = new Set<string>();
  if (reqHost) {
    hosts.add(reqHost.toLowerCase());
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.host) {
        hosts.add(parsed.host.toLowerCase());
      }
    } catch {
      // Ignore malformed NEXT_PUBLIC_APP_URL
    }
  }

  return hosts;
}

export default clerkMiddleware(async (_auth, req) => {
  // State-changing API routes: verify fetch metadata and origin/referer to prevent CSRF
  if (
    req.nextUrl.pathname.startsWith("/api") &&
    STATE_CHANGING_METHODS.has(req.method)
  ) {
    const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
    if (secFetchSite === "cross-site") {
      return NextResponse.json(
        { error: "Forbidden: Cross-site request rejected" },
        { status: 403 }
      );
    }

    const expectedHosts = getExpectedHosts(req.nextUrl.host);
    const origin = req.headers.get("origin");
    const referer = req.headers.get("referer");
    const sourceHeader = origin !== null ? origin : referer;

    if (sourceHeader !== null) {
      try {
        const sourceUrl = new URL(sourceHeader);
        if (
          !sourceUrl.host ||
          !expectedHosts.has(sourceUrl.host.toLowerCase())
        ) {
          return NextResponse.json(
            { error: "Forbidden: Cross-site request rejected" },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Forbidden: Invalid origin or referer header" },
          { status: 403 }
        );
      }
    }
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
