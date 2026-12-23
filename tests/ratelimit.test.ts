import { describe, it, expect, beforeEach, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { DatabaseInstance } from "@/lib/db";
import {
  checkRateLimit,
  resetRateLimits,
  rateLimitExceededResponse,
} from "@/lib/ratelimit";

type SqlTag = ReturnType<typeof sql>;

/**
 * Simulates a shared PostgreSQL `rate_limits` table across multiple server instances.
 * Evaluates the atomic upsert SQL emitted by `checkRateLimit` against shared state.
 */
function createSharedRateLimitDb() {
  const table = new Map<string, { count: number; reset_at: number }>();
  const dialect = new PgDialect();
  let nowOverride: number | null = null;

  const createInstanceDb = () => {
    const execute = vi.fn(async (query: SqlTag) => {
      const { sql: text, params } = dialect.sqlToQuery(query);
      expect(text.toLowerCase()).toContain("insert into rate_limits");
      expect(text.toLowerCase()).toContain("on conflict");

      // Expected parameter order in the CTE:
      // key, nextResetAt, nowMs, nextResetAt, nowMs, maxRequests, key
      // Or extract unambiguously from the SQL query shape:
      const key = String(params[0]);
      const nextResetAt = Number(params[1]);
      const nowMs = nowOverride ?? Number(params[2]);
      const maxRequests = Number(params[params.length - 2]);

      const existing = table.get(key);
      if (!existing || existing.reset_at <= nowMs) {
        const row = { count: 1, reset_at: nextResetAt };
        table.set(key, row);
        return { rows: [{ ...row, allowed: true }] };
      }

      if (existing.count < maxRequests) {
        const row = {
          count: existing.count + 1,
          reset_at: existing.reset_at,
        };
        table.set(key, row);
        return { rows: [{ ...row, allowed: true }] };
      }

      // Blocked: existing row must NOT be modified (count stays <= maxRequests, reset_at unchanged)
      return { rows: [{ ...existing, allowed: false }] };
    });

    return { execute } as unknown as DatabaseInstance;
  };

  return {
    table,
    setNow(ms: number | null) {
      nowOverride = ms;
    },
    createInstanceDb,
  };
}

describe("Rate Limiter Suite (Item 12 / S4 DB-backed)", () => {
  const noExecDb = {} as DatabaseInstance;

  beforeEach(() => {
    resetRateLimits();
    vi.restoreAllMocks();
  });

  it("permits requests within configured window and count (in-memory fallback)", async () => {
    const key = "test-user-1";
    const res1 = await checkRateLimit(
      key,
      { windowMs: 1000, maxRequests: 3 },
      noExecDb
    );
    expect(res1.success).toBe(true);
    expect(res1.remaining).toBe(2);

    const res2 = await checkRateLimit(
      key,
      { windowMs: 1000, maxRequests: 3 },
      noExecDb
    );
    expect(res2.success).toBe(true);
    expect(res2.remaining).toBe(1);

    const res3 = await checkRateLimit(
      key,
      { windowMs: 1000, maxRequests: 3 },
      noExecDb
    );
    expect(res3.success).toBe(true);
    expect(res3.remaining).toBe(0);
  });

  it("blocks requests that exceed maxRequests limit (in-memory fallback)", async () => {
    const key = "test-user-burst";
    for (let i = 0; i < 5; i++) {
      await checkRateLimit(key, { windowMs: 1000, maxRequests: 5 }, noExecDb);
    }

    const blocked = await checkRateLimit(
      key,
      { windowMs: 1000, maxRequests: 5 },
      noExecDb
    );
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);

    const httpResponse = rateLimitExceededResponse(blocked);
    expect(httpResponse.status).toBe(429);
    expect(httpResponse.headers.get("Retry-After")).toBeDefined();
    expect(httpResponse.headers.get("X-RateLimit-Limit")).toBe("5");
  });

  it("resets limit window after expiry (in-memory fallback)", async () => {
    const key = "test-user-reset";
    const res = await checkRateLimit(
      key,
      { windowMs: -1, maxRequests: 1 },
      noExecDb
    ); // immediate expiry
    expect(res.success).toBe(true);

    // Next request should start new window
    const resAfterExpiry = await checkRateLimit(
      key,
      {
        windowMs: 1000,
        maxRequests: 1,
      },
      noExecDb
    );
    expect(resAfterExpiry.success).toBe(true);
  });

  it("enforces rate limit across two separate server instances sharing the database", async () => {
    const sharedDb = createSharedRateLimitDb();
    const dbInstanceA = sharedDb.createInstanceDb();
    const dbInstanceB = sharedDb.createInstanceDb();

    // Load two isolated module instances of `@/lib/ratelimit` (separate memoryStore Maps)
    vi.resetModules();
    const instanceA = await import("@/lib/ratelimit");
    vi.resetModules();
    const instanceB = await import("@/lib/ratelimit");

    const key = "join_group:user-shared";
    const options = { windowMs: 60_000, maxRequests: 3 };

    const r1 = await instanceA.checkRateLimit(key, options, dbInstanceA);
    expect(r1).toMatchObject({ success: true, limit: 3, remaining: 2 });

    const r2 = await instanceB.checkRateLimit(key, options, dbInstanceB);
    expect(r2).toMatchObject({ success: true, limit: 3, remaining: 1 });
    expect(r2.resetTime).toBe(r1.resetTime);

    const r3 = await instanceA.checkRateLimit(key, options, dbInstanceA);
    expect(r3).toMatchObject({ success: true, limit: 3, remaining: 0 });
    expect(r3.resetTime).toBe(r1.resetTime);

    // 4th request hits Instance B and must be blocked without extending reset_at or exceeding maxRequests
    const r4 = await instanceB.checkRateLimit(key, options, dbInstanceB);
    expect(r4).toEqual({
      success: false,
      limit: 3,
      remaining: 0,
      resetTime: r1.resetTime,
    });
    expect(sharedDb.table.get(key)).toEqual({
      count: 3,
      reset_at: r1.resetTime,
    });

    // Advance past window expiry and verify reset on Instance A
    sharedDb.setNow(r1.resetTime + 1);
    vi.spyOn(Date, "now").mockReturnValue(r1.resetTime + 1);
    const r5 = await instanceA.checkRateLimit(key, options, dbInstanceA);
    expect(r5.success).toBe(true);
    expect(r5.remaining).toBe(2);
    expect(r5.resetTime).toBe(r1.resetTime + 1 + 60_000);
  });

  it("handles mocked DB execute returning empty rows when blocked", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ count: 1, reset_at: Date.now() + 10_000, allowed: true }],
      })
      .mockResolvedValueOnce({ rows: [] });
    const mockDb = { execute } as unknown as DatabaseInstance;

    const first = await checkRateLimit(
      "mock-empty",
      { windowMs: 10_000, maxRequests: 1 },
      mockDb
    );
    expect(first.success).toBe(true);
    expect(first.remaining).toBe(0);

    const second = await checkRateLimit(
      "mock-empty",
      { windowMs: 10_000, maxRequests: 1 },
      mockDb
    );
    expect(second.success).toBe(false);
    expect(second.remaining).toBe(0);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
