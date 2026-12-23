import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/models";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  isValidBackgroundStyle,
  resolveBackgroundStyle,
} from "@/lib/theme-options";

function getStoredPreferences(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

// GET /api/users/preferences - Fetch the authenticated user's preferences
export async function GET() {
  try {
    const authResult = await requireAuth();
    if (!authResult.success) {
      return authResult.response;
    }

    const stored = getStoredPreferences(authResult.context.user.preferences);
    const background = resolveBackgroundStyle(stored.background);

    return NextResponse.json({ preferences: { background } }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Internal Server Error: Could not load user preferences" },
      { status: 500 }
    );
  }
}

// PATCH /api/users/preferences - Update the authenticated user's preferences (self-only)
export async function PATCH(req: NextRequest) {
  try {
    const authResult = await requireAuth();
    if (!authResult.success) {
      return authResult.response;
    }

    const currentUserId = authResult.context.userId;
    const rateLimit = await checkRateLimit(`user_preferences:${currentUserId}`, {
      windowMs: 60_000,
      maxRequests: 30,
    });
    if (!rateLimit.success) {
      return rateLimitExceededResponse(rateLimit);
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Bad Request: Invalid JSON body" },
        { status: 400 }
      );
    }

    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Bad Request: Invalid JSON body" },
        { status: 400 }
      );
    }

    const { background } = rawBody as Record<string, unknown>;
    if (!isValidBackgroundStyle(background)) {
      return NextResponse.json(
        { error: "Validation Error: Invalid background style" },
        { status: 400 }
      );
    }

    const existing = getStoredPreferences(authResult.context.user.preferences);
    const nextPreferences = {
      ...existing,
      background,
    };

    const [updatedUser] = await db
      .update(users)
      .set({
        preferences: nextPreferences,
        updatedAt: new Date(),
      })
      .where(eq(users.id, currentUserId))
      .returning({ preferences: users.preferences });

    if (!updatedUser) {
      return NextResponse.json(
        { error: "Not Found: User not found" },
        { status: 404 }
      );
    }

    const resolved = resolveBackgroundStyle(
      getStoredPreferences(updatedUser.preferences).background
    );

    return NextResponse.json(
      { preferences: { background: resolved } },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Internal Server Error: Could not update user preferences" },
      { status: 500 }
    );
  }
}
