import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/permissions", () => ({ isGroupMember: vi.fn() }));
vi.mock("@/lib/exam-prep/challenges/daily-cap", () => ({
  consumeLoungeAiDailyQuota: vi.fn(),
  dailyCapExceededResponse: vi.fn((limit: number) =>
    NextResponse.json(
      { error: "This study lounge has reached its daily AI call limit. Please try again tomorrow UTC." },
      { status: 429, headers: { "X-Daily-AI-Limit": String(limit) } }
    )
  ),
}));

import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { resetRateLimits } from "@/lib/ratelimit";
import { consumeLoungeAiDailyQuota } from "@/lib/exam-prep/challenges/daily-cap";
import { MAX_BULLET_LENGTH } from "@/lib/exam-prep/grader/constants";
import { POST as transcribePost } from "@/app/api/groups/[groupId]/exam-prep/transcribe/route";

const ctx = (groupId = "g1") => ({ params: Promise.resolve({ groupId }) });

function makeAudioReq(
  blob: Blob | string | null,
  fieldName = "audio",
  url = "http://localhost/api/groups/g1/exam-prep/transcribe"
) {
  const fd = new FormData();
  if (blob !== null) fd.append(fieldName, blob);
  return new NextRequest(url, { method: "POST", body: fd });
}

function mockAuthOk(userId = "u1") {
  vi.mocked(requireAuth).mockResolvedValue({
    success: true,
    context: { userId, clerkId: "clerk-u1", user: {} as never },
  });
}

describe("POST /api/groups/[groupId]/exam-prep/transcribe", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimits();
    process.env = { ...origEnv, GROQ_API_KEY: "test-groq-secret-key", LLM_API_KEY: "" };
    mockAuthOk();
    vi.mocked(isGroupMember).mockResolvedValue(true);
    vi.mocked(consumeLoungeAiDailyQuota).mockResolvedValue({
      allowed: true,
      remaining: 99,
      limit: 100,
      usageDate: "2026-12-22",
    });
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
  });

  it("enforces auth (401), groupId (400), membership (403), and rate limit (429)", async () => {
    vi.mocked(requireAuth).mockResolvedValueOnce({
      success: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx())).status).toBe(401);

    expect((await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx(""))).status).toBe(400);

    vi.mocked(isGroupMember).mockResolvedValueOnce(false);
    expect((await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx())).status).toBe(403);

    globalThis.fetch = vi.fn().mockImplementation(
      async () => new Response(JSON.stringify({ text: "ok" }), { status: 200 })
    );
    for (let i = 0; i < 20; i++) {
      const res = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx());
      expect(res.status).toBe(200);
    }
    const limited = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx());
    expect(limited.status).toBe(429);
  });

  it("rejects malformed multipart, missing/empty/oversized audio, and invalid MIME types with 400", async () => {
    const badReq = new NextRequest("http://localhost/api/groups/g1/exam-prep/transcribe", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=broken" },
      body: "not-valid-multipart",
    });
    expect((await transcribePost(badReq, ctx())).status).toBe(400);

    expect((await transcribePost(makeAudioReq("not-a-file"), ctx())).status).toBe(400);
    expect((await transcribePost(makeAudioReq(null), ctx())).status).toBe(400);
    expect((await transcribePost(makeAudioReq(new Blob([], { type: "audio/webm" })), ctx())).status).toBe(400);

    const tooBig = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "audio/webm" });
    expect((await transcribePost(makeAudioReq(tooBig), ctx())).status).toBe(400);

    expect((await transcribePost(makeAudioReq(new Blob(["hi"], { type: "text/plain" })), ctx())).status).toBe(400);
    expect((await transcribePost(makeAudioReq(new Blob(["hi"], { type: "video/mp4" })), ctx())).status).toBe(400);
  });

  it("returns 503 when GROQ_API_KEY and LLM_API_KEY are absent and 429 when daily quota is exhausted", async () => {
    process.env.GROQ_API_KEY = "";
    process.env.LLM_API_KEY = "";
    const noKeyRes = await transcribePost(
      makeAudioReq(new Blob(["audio"], { type: "audio/webm;codecs=opus" })),
      ctx()
    );
    expect(noKeyRes.status).toBe(503);
    expect(consumeLoungeAiDailyQuota).not.toHaveBeenCalled();

    process.env.LLM_API_KEY = "fallback-key";
    vi.mocked(consumeLoungeAiDailyQuota).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 100,
      usageDate: "2026-12-22",
    });
    const capRes = await transcribePost(
      makeAudioReq(new Blob(["audio"], { type: "audio/webm;codecs=opus" })),
      ctx()
    );
    expect(capRes.status).toBe(429);
  });

  it("posts multipart FormData to Groq Whisper, normalizes MIME extension, trims/caps output, and never leaks secrets on error", async () => {
    process.env.GROQ_WHISPER_MODEL = "whisper-large-v3";
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: `  ${"x".repeat(MAX_BULLET_LENGTH * 2 + 25)}  ` }), {
        status: 200,
      })
    );
    globalThis.fetch = fetchMock;

    const res = await transcribePost(
      makeAudioReq(new Blob(["opus-bytes"], { type: "audio/webm;codecs=opus" })),
      ctx()
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.provider).toBe("groq");
    expect(body.model).toBe("whisper-large-v3");
    expect(body.text).toHaveLength(MAX_BULLET_LENGTH * 2);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-groq-secret-key"
    );
    const outboundForm = init.body as FormData;
    expect(outboundForm.get("model")).toBe("whisper-large-v3");
    expect(outboundForm.get("response_format")).toBe("json");
    expect(outboundForm.get("language")).toBe("en");
    const file = outboundForm.get("file") as File;
    expect(file.name).toBe("audio.webm");

    // Upstream 429 -> 429
    fetchMock.mockResolvedValueOnce(new Response("rate limit test-groq-secret-key", { status: 429 }));
    const rlRes = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/ogg" })), ctx());
    expect(rlRes.status).toBe(429);
    expect(JSON.stringify(await rlRes.json())).not.toContain("test-groq-secret-key");

    // Upstream 500 -> 502 without leaking body or key
    fetchMock.mockResolvedValueOnce(
      new Response("internal upstream failure test-groq-secret-key", { status: 500 })
    );
    const badGw = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/wav" })), ctx());
    expect(badGw.status).toBe(502);
    const badGwBody = JSON.stringify(await badGw.json());
    expect(badGwBody).not.toContain("test-groq-secret-key");
    expect(badGwBody).not.toContain("internal upstream failure");

    // Fetch throws -> 502 without leaking
    fetchMock.mockRejectedValueOnce(new Error("connect failed test-groq-secret-key"));
    const throwRes = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/mp4" })), ctx());
    expect(throwRes.status).toBe(502);
    expect(JSON.stringify(await throwRes.json())).not.toContain("test-groq-secret-key");
  });

  it("rejects oversized Content-Length before parsing formData and accepts exact 5 MB boundary", async () => {
    const oversizedReq = new NextRequest("http://localhost/api/groups/g1/exam-prep/transcribe", {
      method: "POST",
      headers: { "content-length": String(5 * 1024 * 1024 + 65_537) },
      body: "ignored",
    });
    const formDataSpy = vi.spyOn(oversizedReq, "formData");
    const clRes = await transcribePost(oversizedReq, ctx());
    expect(clRes.status).toBe(413);
    expect(formDataSpy).not.toHaveBeenCalled();

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: "exact boundary" }), { status: 200 })
    );
    const exactMax = new Blob([new Uint8Array(5 * 1024 * 1024)], { type: "audio/webm" });
    const exactRes = await transcribePost(makeAudioReq(exactMax), ctx());
    expect(exactRes.status).toBe(200);
    expect((await exactRes.json()).text).toBe("exact boundary");
  });

  it("returns 502 on upstream 200 with invalid JSON or non-string text, and handles whitespace-only env vars", async () => {
    process.env.GROQ_API_KEY = "   ";
    process.env.LLM_API_KEY = "fallback-trimmed-key";
    process.env.GROQ_WHISPER_MODEL = "   ";

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ text: 123 }), { status: 200 }));
    globalThis.fetch = fetchMock;

    const badJsonRes = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx());
    expect(badJsonRes.status).toBe(502);
    expect((fetchMock.mock.calls[0]![1].headers as Record<string, string>).Authorization).toBe(
      "Bearer fallback-trimmed-key"
    );
    expect((fetchMock.mock.calls[0]![1].body as FormData).get("model")).toBe(
      "whisper-large-v3-turbo"
    );

    const badShapeRes = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx());
    expect(badShapeRes.status).toBe(502);
  });

  it("catches unexpected post-auth errors and returns 500 without leaking secrets", async () => {
    vi.mocked(isGroupMember).mockRejectedValueOnce(new Error("db failed test-groq-secret-key"));
    const memberErrRes = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx());
    expect(memberErrRes.status).toBe(500);
    const memberErrBody = JSON.stringify(await memberErrRes.json());
    expect(memberErrBody).not.toContain("test-groq-secret-key");
    expect(memberErrBody).not.toContain("db failed");

    vi.mocked(consumeLoungeAiDailyQuota).mockRejectedValueOnce(
      new Error("quota sql error test-groq-secret-key")
    );
    const quotaErrRes = await transcribePost(makeAudioReq(new Blob(["a"], { type: "audio/webm" })), ctx());
    expect(quotaErrRes.status).toBe(500);
    const quotaErrBody = JSON.stringify(await quotaErrRes.json());
    expect(quotaErrBody).not.toContain("test-groq-secret-key");
    expect(quotaErrBody).not.toContain("quota sql error");
  });
});
