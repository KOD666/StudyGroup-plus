import { NextRequest, NextResponse } from "next/server";
import { eq, and, isNull } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { notifications } from "@/models";

// POST /api/notifications/read - Mark one or all notifications as read
export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if (!authResult.success) {
    return authResult.response;
  }

  const currentUserId = authResult.context.userId;

  let rawBody: unknown = {};
  try {
    rawBody = await req.json();
  } catch {
    // If empty body, default to markAll
    rawBody = { markAll: true };
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Bad Request: Invalid JSON body" },
      { status: 400 }
    );
  }

  const body = rawBody as { notificationId?: unknown; markAll?: unknown };
  if (body.notificationId !== undefined && body.notificationId !== null) {
    if (
      typeof body.notificationId !== "string" ||
      !body.notificationId.trim() ||
      body.notificationId.trim().length > 128
    ) {
      return NextResponse.json(
        { error: "Validation Error: notificationId must be a valid string" },
        { status: 400 }
      );
    }
  }

  try {
    const now = new Date();
    const notificationId =
      typeof body.notificationId === "string" ? body.notificationId.trim() : null;

    if (notificationId) {
      await db
        .update(notifications)
        .set({ readAt: now })
        .where(
          and(
            eq(notifications.id, notificationId),
            eq(notifications.recipientId, currentUserId)
          )
        );
    } else {
      // Mark all unread as read
      await db
        .update(notifications)
        .set({ readAt: now })
        .where(
          and(
            eq(notifications.recipientId, currentUserId),
            isNull(notifications.readAt)
          )
        );
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Failed to mark notifications read:", error);
    return NextResponse.json(
      { error: "Internal Server Error: Could not mark notifications as read" },
      { status: 500 }
    );
  }
}
