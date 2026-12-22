import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, type DatabaseInstance } from "@/lib/db";
import { extractExecuteRows, getExecuteFn } from "@/lib/db-execute";

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetTime: number;
}

const memoryStore = new Map<string, { count: number; resetTime: number }>();

/**
 * Database-backed fixed-window rate limiter for serverless endpoints.
 * Uses a single atomic PostgreSQL upsert when `database.execute` is available,
 * and falls back to an in-memory map only when `database.execute` is unavailable.
 */
export async function checkRateLimit(
  key: string,
  options: RateLimitOptions = { windowMs: 60 * 1000, maxRequests: 30 },
  database?: DatabaseInstance
): Promise<RateLimitResult> {
  const nowMs = Date.now();
  const limit = Math.max(0, Math.floor(options.maxRequests));
  const nextResetAt = nowMs + options.windowMs;

  if (limit === 0) {
    return {
      success: false,
      limit: 0,
      remaining: 0,
      resetTime: nowMs + Math.max(0, options.windowMs),
    };
  }

  const execute = getExecuteFn(database ?? db);
  if (execute) {
    const raw = await execute(sql`
      WITH upserted AS (
        INSERT INTO rate_limits (key, count, reset_at, updated_at)
        VALUES (${key}, 1, ${nextResetAt}, NOW())
        ON CONFLICT (key) DO UPDATE SET
          count = CASE
            WHEN rate_limits.reset_at <= ${nowMs} THEN 1
            ELSE rate_limits.count + 1
          END,
          reset_at = CASE
            WHEN rate_limits.reset_at <= ${nowMs} THEN ${nextResetAt}
            ELSE rate_limits.reset_at
          END,
          updated_at = NOW()
        WHERE rate_limits.reset_at <= ${nowMs}
           OR rate_limits.count < ${limit}
        RETURNING count, reset_at
      )
      SELECT count, reset_at, true AS allowed FROM upserted
      UNION ALL
      SELECT count, reset_at, false AS allowed FROM rate_limits
      WHERE key = ${key} AND NOT EXISTS (SELECT 1 FROM upserted)
      LIMIT 1
    `);

    const rows = extractExecuteRows(raw);
    const row = rows[0];
    if (!row) {
      return {
        success: false,
        limit,
        remaining: 0,
        resetTime: nowMs + Math.max(0, options.windowMs),
      };
    }

    const count = Number(row.count ?? limit);
    const resetTime = Number(row.reset_at ?? row.resetAt ?? nextResetAt);
    const success =
      row.allowed !== undefined ? Boolean(row.allowed) : count <= limit;

    return {
      success,
      limit,
      remaining: success ? Math.max(0, limit - count) : 0,
      resetTime,
    };
  }

  const record = memoryStore.get(key);
  if (!record || nowMs >= record.resetTime) {
    memoryStore.set(key, { count: 1, resetTime: nextResetAt });
    return {
      success: true,
      limit,
      remaining: limit - 1,
      resetTime: nextResetAt,
    };
  }

  if (record.count >= limit) {
    return {
      success: false,
      limit,
      remaining: 0,
      resetTime: record.resetTime,
    };
  }

  record.count++;
  return {
    success: true,
    limit,
    remaining: limit - record.count,
    resetTime: record.resetTime,
  };
}

/**
 * Helper to produce a standard 429 Too Many Requests HTTP response
 */
export function rateLimitExceededResponse(
  result: RateLimitResult
): NextResponse {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((result.resetTime - Date.now()) / 1000)
  );

  return NextResponse.json(
    {
      error:
        "Too Many Requests: Rate limit exceeded. Please try again after a brief pause.",
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": retryAfterSeconds.toString(),
        "X-RateLimit-Limit": result.limit.toString(),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": result.resetTime.toString(),
      },
    }
  );
}

/**
 * Resets rate limit store (used in testing and cleanup)
 */
export function resetRateLimits(key?: string): void {
  if (key) {
    memoryStore.delete(key);
  } else {
    memoryStore.clear();
  }
}
