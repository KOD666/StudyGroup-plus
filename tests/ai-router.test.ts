import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  DEFAULT_GROQ_TEXT_MODEL,
  DEFAULT_GROQ_VISION_MODEL,
  DEFAULT_GEMINI_MODEL,
  MAX_GROQ_VISION_IMAGES,
  getConfiguredProviders,
  callStructuredJson,
  callVisionOcr,
} from "@/lib/ai/router";
import { AiRouterError } from "@/lib/ai/types";

const ENV_KEYS = [
  "GROQ_API_KEY",
  "LLM_API_KEY",
  "GROQ_MODEL",
  "GROQ_VISION_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
] as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function textResponse(body: string, status: number): Response {
  return new Response(body, { status });
}

describe("AI Router (lib/ai/router)", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it("exports expected model and limit constants", () => {
    expect(DEFAULT_GROQ_TEXT_MODEL).toBe("llama-3.3-70b-versatile");
    expect(DEFAULT_GROQ_VISION_MODEL).toBe("qwen/qwen3.8-27b");
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(MAX_GROQ_VISION_IMAGES).toBe(3);
  });

  describe("getConfiguredProviders", () => {
    it("returns null providers when no keys are set", () => {
      expect(getConfiguredProviders()).toEqual({ groq: null, gemini: null });
    });

    it("falls back to LLM_API_KEY and reads custom model overrides", () => {
      process.env.LLM_API_KEY = "llm-secret";
      process.env.GROQ_MODEL = "custom-groq";
      process.env.GROQ_VISION_MODEL = "custom-vision";
      process.env.GEMINI_API_KEY = "gemini-secret";
      process.env.GEMINI_MODEL = "custom-gemini";

      expect(getConfiguredProviders()).toEqual({
        groq: {
          apiKey: "llm-secret",
          textModel: "custom-groq",
          visionModel: "custom-vision",
        },
        gemini: {
          apiKey: "gemini-secret",
          model: "custom-gemini",
        },
      });
    });

    it("prefers GROQ_API_KEY over LLM_API_KEY and uses defaults", () => {
      process.env.GROQ_API_KEY = "groq-primary";
      process.env.LLM_API_KEY = "llm-secondary";

      expect(getConfiguredProviders()).toEqual({
        groq: {
          apiKey: "groq-primary",
          textModel: DEFAULT_GROQ_TEXT_MODEL,
          visionModel: DEFAULT_GROQ_VISION_MODEL,
        },
        gemini: null,
      });
    });
  });

  describe("callStructuredJson", () => {
    it("throws NO_PROVIDER_CONFIGURED (503) when no provider is configured", async () => {
      await expect(
        callStructuredJson({
          systemPrompt: "sys",
          userPrompt: "usr",
        })
      ).rejects.toMatchObject({
        name: "AiRouterError",
        code: "NO_PROVIDER_CONFIGURED",
        status: 503,
      });
    });

    it("calls Groq by default with expected payload and maps usage", async () => {
      process.env.GROQ_API_KEY = "groq-key";
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: '{"score":5,"ok":true}' } }],
          usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
        })
      );

      const res = await callStructuredJson<{ score: number; ok: boolean }>({
        systemPrompt: "Grade strictly",
        userPrompt: "Answer",
        fetchImpl,
      });

      expect(res).toEqual({
        data: { score: 5, ok: true },
        rawText: '{"score":5,"ok":true}',
        provider: "groq",
        model: DEFAULT_GROQ_TEXT_MODEL,
        usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
        fallbackUsed: false,
      });

      const [url, init] = fetchImpl.mock.calls[0]!;
      expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
      expect(init?.method).toBe("POST");
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer groq-key");
      expect(JSON.parse(String(init?.body))).toEqual({
        model: DEFAULT_GROQ_TEXT_MODEL,
        messages: [
          { role: "system", content: "Grade strictly" },
          { role: "user", content: "Answer" },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: 1024,
      });
    });

    it("strips markdown json fences and defaults missing usage to 0", async () => {
      process.env.GEMINI_API_KEY = "gem-key";
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          candidates: [
            {
              content: {
                parts: [{ text: '```json\n{"items":["a"]}\n```' }],
              },
            },
          ],
        })
      );

      const res = await callStructuredJson<{ items: string[] }>({
        systemPrompt: "sys",
        userPrompt: "usr",
        preferredProvider: "gemini",
        temperature: 0.2,
        maxTokens: 512,
        fetchImpl,
      });

      expect(res.data).toEqual({ items: ["a"] });
      expect(res.provider).toBe("gemini");
      expect(res.model).toBe(DEFAULT_GEMINI_MODEL);
      expect(res.usage).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
      expect(res.fallbackUsed).toBe(false);

      const [url, init] = fetchImpl.mock.calls[0]!;
      expect(url).toBe(
        `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent`
      );
      expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("gem-key");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.parse(String(init?.body))).toEqual({
        systemInstruction: { parts: [{ text: "sys" }] },
        contents: [{ role: "user", parts: [{ text: "usr" }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 512,
          responseMimeType: "application/json",
        },
      });
    });

    it("falls back to Gemini when Groq returns 429 or >=500", async () => {
      process.env.GROQ_API_KEY = "groq-key";
      process.env.GEMINI_API_KEY = "gem-key";
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(textResponse("rate limited", 429))
        .mockResolvedValueOnce(
          jsonResponse({
            candidates: [{ content: { parts: [{ text: '{"via":"gemini"}' }] } }],
            usageMetadata: {
              promptTokenCount: 5,
              candidatesTokenCount: 3,
              totalTokenCount: 8,
            },
          })
        );

      const res = await callStructuredJson<{ via: string }>({
        systemPrompt: "sys",
        userPrompt: "usr",
        fetchImpl,
      });

      expect(res).toEqual({
        data: { via: "gemini" },
        rawText: '{"via":"gemini"}',
        provider: "gemini",
        model: DEFAULT_GEMINI_MODEL,
        usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 },
        fallbackUsed: true,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    it("throws RATE_LIMITED (429) when all configured providers fail with 429", async () => {
      process.env.GROQ_API_KEY = "groq-secret-123";
      process.env.GEMINI_API_KEY = "gemini-secret-456";
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(textResponse("raw body secret groq-secret-123", 429))
        .mockResolvedValueOnce(textResponse("raw body secret gemini-secret-456", 429));

      let caught: unknown;
      try {
        await callStructuredJson({
          systemPrompt: "sys",
          userPrompt: "usr",
          fetchImpl,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(AiRouterError);
      const routerErr = caught as AiRouterError;
      expect(routerErr.code).toBe("RATE_LIMITED");
      expect(routerErr.status).toBe(429);
      expect(routerErr.message).not.toContain("groq-secret-123");
      expect(routerErr.message).not.toContain("gemini-secret-456");
      expect(routerErr.message).not.toContain("raw body secret");
    });

    it("throws INVALID_JSON and does not leak raw body when JSON parsing fails", async () => {
      process.env.GROQ_API_KEY = "groq-key";
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: "not valid json SECRET_RAW_TEXT" } }],
        })
      );

      let caught: unknown;
      try {
        await callStructuredJson({
          systemPrompt: "sys",
          userPrompt: "usr",
          fetchImpl,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(AiRouterError);
      const routerErr = caught as AiRouterError;
      expect(routerErr.code).toBe("INVALID_JSON");
      expect(routerErr.message).not.toContain("SECRET_RAW_TEXT");
    });

    it("sanitizes Gemini API key from error messages on HTTP 500", async () => {
      process.env.GEMINI_API_KEY = "AIzaSySecretKey999";
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(textResponse("internal error AIzaSySecretKey999", 500));

      let caught: unknown;
      try {
        await callStructuredJson({
          systemPrompt: "sys",
          userPrompt: "usr",
          fetchImpl,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(AiRouterError);
      const routerErr = caught as AiRouterError;
      expect(routerErr.code).toBe("PROVIDER_ERROR");
      expect(routerErr.message).not.toContain("AIzaSySecretKey999");
      expect(routerErr.message).not.toContain("internal error");
    });

    it("does not fall back on non-429 4xx client errors", async () => {
      process.env.GROQ_API_KEY = "groq-key";
      process.env.GEMINI_API_KEY = "gem-key";
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(textResponse("bad req", 400));

      await expect(
        callStructuredJson({
          systemPrompt: "sys",
          userPrompt: "usr",
          fetchImpl,
        })
      ).rejects.toMatchObject({
        code: "PROVIDER_ERROR",
        status: 400,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it("falls back from Gemini to Groq when preferredProvider is gemini and Gemini returns 500", async () => {
      process.env.GROQ_API_KEY = "groq-key";
      process.env.GEMINI_API_KEY = "gem-key";
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(textResponse("gemini 500", 500))
        .mockResolvedValueOnce(
          jsonResponse({
            choices: [{ message: { content: '{"via":"groq"}' } }],
          })
        );

      const res = await callStructuredJson<{ via: string }>({
        systemPrompt: "sys",
        userPrompt: "usr",
        preferredProvider: "gemini",
        fetchImpl,
      });

      expect(res.data).toEqual({ via: "groq" });
      expect(res.provider).toBe("groq");
      expect(res.fallbackUsed).toBe(true);
    });
  });

  describe("callVisionOcr", () => {
    const imgBytes = new Uint8Array([1, 2, 3, 4]);
    const expectedBase64 = Buffer.from(imgBytes).toString("base64");

    it("throws when images array is empty", async () => {
      process.env.GEMINI_API_KEY = "gem-key";
      await expect(callVisionOcr({ images: [] })).rejects.toBeInstanceOf(AiRouterError);
    });

    it("throws NO_PROVIDER_CONFIGURED (503) when no provider is configured", async () => {
      await expect(
        callVisionOcr({ images: [{ bytes: imgBytes, mimeType: "image/png" }] })
      ).rejects.toMatchObject({
        name: "AiRouterError",
        code: "NO_PROVIDER_CONFIGURED",
        status: 503,
      });
    });

    it("defaults to Gemini for vision OCR with verbatim transcription prompt", async () => {
      process.env.GEMINI_API_KEY = "gem-key";
      process.env.GROQ_API_KEY = "groq-key";
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          candidates: [{ content: { parts: [{ text: "Q1. Define CAP theorem [5]" }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 25, totalTokenCount: 125 },
        })
      );

      const res = await callVisionOcr({
        images: [{ bytes: imgBytes, mimeType: "image/png" }],
        fetchImpl,
      });

      expect(res).toEqual({
        text: "Q1. Define CAP theorem [5]",
        provider: "gemini",
        model: DEFAULT_GEMINI_MODEL,
        usage: { promptTokens: 100, completionTokens: 25, totalTokens: 125 },
        fallbackUsed: false,
      });

      const [url, init] = fetchImpl.mock.calls[0]!;
      expect(String(url)).toContain("generativelanguage.googleapis.com");
      const body = JSON.parse(String(init?.body));
      expect(body.contents[0].parts[0]).toEqual({
        text: "Transcribe all visible text, headings, equations, and question numbers/marks accurately. Preserve reading order. Return plain text only.",
      });
      expect(body.contents[0].parts[1]).toEqual({
        inlineData: { mimeType: "image/png", data: expectedBase64 },
      });
    });

    it("falls back to Groq when Gemini fails and images <= MAX_GROQ_VISION_IMAGES", async () => {
      process.env.GEMINI_API_KEY = "gem-key";
      process.env.GROQ_API_KEY = "groq-key";
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(textResponse("upstream unavailable", 503))
        .mockResolvedValueOnce(
          jsonResponse({
            choices: [{ message: { content: "Transcribed via Groq" } }],
            usage: { prompt_tokens: 50, completion_tokens: 10, total_tokens: 60 },
          })
        );

      const res = await callVisionOcr({
        images: [{ bytes: imgBytes, mimeType: "image/jpeg" }],
        prompt: "Custom OCR prompt",
        fetchImpl,
      });

      expect(res).toEqual({
        text: "Transcribed via Groq",
        provider: "groq",
        model: DEFAULT_GROQ_VISION_MODEL,
        usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60 },
        fallbackUsed: true,
      });

      const [url, init] = fetchImpl.mock.calls[1]!;
      expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe(DEFAULT_GROQ_VISION_MODEL);
      expect(body.messages[0].content).toEqual([
        { type: "text", text: "Custom OCR prompt" },
        {
          type: "image_url",
          image_url: { url: `data:image/jpeg;base64,${expectedBase64}` },
        },
      ]);
    });

    it("prefers Gemini first and skips Groq when images exceed MAX_GROQ_VISION_IMAGES", async () => {
      process.env.GEMINI_API_KEY = "gem-key";
      process.env.GROQ_API_KEY = "groq-key";
      const fourImages = Array.from({ length: 4 }, () => ({
        bytes: imgBytes,
        mimeType: "image/png",
      }));

      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(textResponse("gemini down", 500));

      await expect(
        callVisionOcr({
          images: fourImages,
          preferredProvider: "groq",
          fetchImpl,
        })
      ).rejects.toBeInstanceOf(AiRouterError);

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(String(fetchImpl.mock.calls[0]![0])).toContain(
        "generativelanguage.googleapis.com"
      );
    });

    it("caps Groq vision payload to MAX_GROQ_VISION_IMAGES when only Groq is configured", async () => {
      process.env.GROQ_API_KEY = "groq-key";
      const fourImages = Array.from({ length: 4 }, () => ({
        bytes: imgBytes,
        mimeType: "image/png",
      }));

      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: "First 3 pages" } }],
        })
      );

      const res = await callVisionOcr({ images: fourImages, fetchImpl });
      expect(res.provider).toBe("groq");
      expect(res.text).toBe("First 3 pages");
      const body = JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body));
      // 1 text part + MAX_GROQ_VISION_IMAGES (3) image_url parts = 4 items
      expect(body.messages[0].content).toHaveLength(1 + MAX_GROQ_VISION_IMAGES);
    });
  });
});
