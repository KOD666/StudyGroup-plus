import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, type DatabaseInstance } from "@/lib/db";

export const LOUNGE_DAILY_AI_CAP = 100;

export interface DailyAiQuotaResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  usageDate: string;
}

const inMemoryDailyQuotas = new Map<string, number>();

export function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Resets the process-memory fallback quota map (used in unit tests).
 */
export function resetInMemoryDailyQuotas(): void {
  inMemoryDailyQuotas.clear();
}

type ExecuteFn = (query: ReturnType<typeof sql>) => Promise<unknown>;

function getExecuteFn(database: DatabaseInstance): ExecuteFn | null {
  try {
    const candidate = (database as unknown as { execute?: unknown })?.execute;
    return typeof candidate === "function"
      ? (candidate as ExecuteFn).bind(database)
      : null;
  } catch {
    // Unconfigured db Proxy throws when DATABASE_URL is absent in unit tests.
    return null;
  }
}

/**
 * Atomically consumes `cost` AI calls from a lounge's UTC daily quota.
 * Falls back to an in-memory map only when `database.execute` is unavailable.
 */
export async function consumeLoungeAiDailyQuota(
  groupId: string,
  cap = LOUNGE_DAILY_AI_CAP,
  database?: DatabaseInstance,
  cost = 1
): Promise<DailyAiQuotaResult> {
  const usageDate = getUtcDateKey();
  const limit = Math.max(0, Math.floor(cap));
  const charge = Math.max(1, Math.trunc(Number.isFinite(cost) ? cost : 1));
  if (limit === 0 || charge > limit) {
    return { allowed: false, remaining: 0, limit, usageDate };
  }

  const d = database ?? db;
  const execute = getExecuteFn(d);

  if (execute) {
    const raw = await execute(sql`
      INSERT INTO lounge_ai_daily_usage (group_id, usage_date, call_count)
      VALUES (${groupId}, ${usageDate}, ${charge})
      ON CONFLICT (group_id, usage_date)
      DO UPDATE SET call_count = lounge_ai_daily_usage.call_count + ${charge}, updated_at = NOW()
      WHERE lounge_ai_daily_usage.call_count + ${charge} <= ${limit}
      RETURNING call_count
    `);
    const rows = Array.isArray(raw)
      ? raw
      : ((raw as { rows?: Array<Record<string, unknown>> } | null)?.rows ?? []);
    if (rows.length === 0) {
      return { allowed: false, remaining: 0, limit, usageDate };
    }
    const first = rows[0] as Record<string, unknown>;
    const count = Number(first.call_count ?? first.callCount ?? limit);
    return {
      allowed: true,
      remaining: Math.max(0, limit - count),
      limit,
      usageDate,
    };
  }

  const key = `${groupId}:${usageDate}`;
  const current = inMemoryDailyQuotas.get(key) ?? 0;
  if (current + charge > limit) {
    return { allowed: false, remaining: 0, limit, usageDate };
  }
  const nextCount = current + charge;
  inMemoryDailyQuotas.set(key, nextCount);
  return {
    allowed: true,
    remaining: Math.max(0, limit - nextCount),
    limit,
    usageDate,
  };
}

export function dailyCapExceededResponse(limit: number): NextResponse {
  return NextResponse.json(
    {
      error:
        "This study lounge has reached its daily AI call limit. Please try again tomorrow UTC.",
    },
    {
      status: 429,
      headers: { "X-Daily-AI-Limit": String(limit) },
    }
  );
}
