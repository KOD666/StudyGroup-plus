import { describe, it, expect, beforeEach } from "vitest";
import {
  checkRateLimit,
  resetRateLimits,
  rateLimitExceededResponse,
} from "@/lib/ratelimit";

describe("Rate Limiter Suite (Item 12)", () => {
  beforeEach(() => {
    resetRateLimits();
  });

  it("permits requests within configured window and count", () => {
    const key = "test-user-1";
    const res1 = checkRateLimit(key, { windowMs: 1000, maxRequests: 3 });
    expect(res1.success).toBe(true);
    expect(res1.remaining).toBe(2);

    const res2 = checkRateLimit(key, { windowMs: 1000, maxRequests: 3 });
    expect(res2.success).toBe(true);
    expect(res2.remaining).toBe(1);

    const res3 = checkRateLimit(key, { windowMs: 1000, maxRequests: 3 });
    expect(res3.success).toBe(true);
    expect(res3.remaining).toBe(0);
  });

  it("blocks requests that exceed maxRequests limit", () => {
    const key = "test-user-burst";
    for (let i = 0; i < 5; i++) {
      checkRateLimit(key, { windowMs: 1000, maxRequests: 5 });
    }

    const blocked = checkRateLimit(key, { windowMs: 1000, maxRequests: 5 });
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);

    const httpResponse = rateLimitExceededResponse(blocked);
    expect(httpResponse.status).toBe(429);
    expect(httpResponse.headers.get("Retry-After")).toBeDefined();
    expect(httpResponse.headers.get("X-RateLimit-Limit")).toBe("5");
  });

  it("resets limit window after expiry", () => {
    const key = "test-user-reset";
    const res = checkRateLimit(key, { windowMs: -1, maxRequests: 1 }); // immediate expiry
    expect(res.success).toBe(true);

    // Next request should start new window
    const resAfterExpiry = checkRateLimit(key, {
      windowMs: 1000,
      maxRequests: 1,
    });
    expect(resAfterExpiry.success).toBe(true);
  });
});
