import { callGeminiGenerate, callGroqChat } from "./providers.ts";
import {
  type AiProvider,
  AiRouterError,
  type StructuredJsonOptions,
  type StructuredJsonResult,
  type VisionOcrOptions,
  type VisionOcrResult,
} from "./types.ts";
export { sanitizeUntrustedDelimiterText } from "./types.ts";

export const DEFAULT_GROQ_TEXT_MODEL = "llama-3.3-70b-versatile";
export const DEFAULT_GROQ_VISION_MODEL = "qwen/qwen3.8-27b";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const MAX_GROQ_VISION_IMAGES = 3;

const DEFAULT_OCR_PROMPT =
  "Transcribe all visible text, headings, equations, and question numbers/marks accurately. Preserve reading order. Return plain text only.";

export interface ConfiguredProviders {
  groq: { apiKey: string; textModel: string; visionModel: string } | null;
  gemini: { apiKey: string; model: string } | null;
}

export function getConfiguredProviders(): ConfiguredProviders {
  const groqKey = (process.env.GROQ_API_KEY || process.env.LLM_API_KEY || "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  return {
    groq: groqKey
      ? {
          apiKey: groqKey,
          textModel: process.env.GROQ_MODEL || DEFAULT_GROQ_TEXT_MODEL,
          visionModel: process.env.GROQ_VISION_MODEL || DEFAULT_GROQ_VISION_MODEL,
        }
      : null,
    gemini: geminiKey
      ? { apiKey: geminiKey, model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL }
      : null,
  };
}

function resolveOrder(preferred: AiProvider, providers: ConfiguredProviders): AiProvider[] {
  const candidates: AiProvider[] = [preferred, preferred === "groq" ? "gemini" : "groq"];
  return candidates.filter((p) => providers[p] !== null);
}

function parseJsonText<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new AiRouterError("AI provider returned invalid JSON.", "INVALID_JSON", 502);
  }
}

async function runWithFallback<T>(
  order: AiProvider[],
  invoke: (provider: AiProvider) => Promise<T>
): Promise<{ result: T; fallbackUsed: boolean }> {
  if (order.length === 0) {
    throw new AiRouterError("No AI provider key configured.", "NO_PROVIDER_CONFIGURED", 503);
  }
  const errors: AiRouterError[] = [];
  for (let i = 0; i < order.length; i++) {
    const provider = order[i]!;
    try {
      return { result: await invoke(provider), fallbackUsed: i > 0 };
    } catch (err) {
      const routerErr =
        err instanceof AiRouterError
          ? err
          : new AiRouterError(`Provider ${provider} request failed.`, "PROVIDER_ERROR", 502);
      const retryable =
        routerErr.status === 429 || routerErr.status >= 500 || routerErr.code === "INVALID_JSON";
      if (!retryable) throw routerErr;
      errors.push(routerErr);
    }
  }
  if (errors.every((e) => e.code === "RATE_LIMITED")) {
    throw new AiRouterError("AI provider rate limit exceeded.", "RATE_LIMITED", 429);
  }
  throw errors[errors.length - 1]!;
}

export async function callStructuredJson<T = unknown>(
  options: StructuredJsonOptions
): Promise<StructuredJsonResult<T>> {
  const providers = getConfiguredProviders();
  const order = resolveOrder(options.preferredProvider ?? "groq", providers);
  const fetchImpl = options.fetchImpl ?? fetch;
  const temperature = options.temperature ?? 0;
  const maxTokens = options.maxTokens ?? 1024;

  const { result, fallbackUsed } = await runWithFallback(order, async (provider) => {
    if (provider === "groq") {
      const cfg = providers.groq!;
      const res = await callGroqChat({
        apiKey: cfg.apiKey,
        model: cfg.textModel,
        messages: [
          { role: "system", content: options.systemPrompt },
          { role: "user", content: options.userPrompt },
        ],
        temperature,
        maxTokens,
        jsonMode: true,
        fetchImpl,
      });
      return { data: parseJsonText<T>(res.text), rawText: res.text, provider, model: cfg.textModel, usage: res.usage };
    }
    const cfg = providers.gemini!;
    const res = await callGeminiGenerate({
      apiKey: cfg.apiKey,
      model: cfg.model,
      systemInstruction: options.systemPrompt,
      parts: [{ text: options.userPrompt }],
      temperature,
      maxTokens,
      jsonMode: true,
      fetchImpl,
    });
    return { data: parseJsonText<T>(res.text), rawText: res.text, provider, model: cfg.model, usage: res.usage };
  });

  return { ...result, fallbackUsed };
}

export async function callVisionOcr(options: VisionOcrOptions): Promise<VisionOcrResult> {
  if (options.images.length === 0) {
    throw new AiRouterError("At least one image is required for OCR.", "PROVIDER_ERROR", 400);
  }
  const providers = getConfiguredProviders();
  if (!providers.groq && !providers.gemini) {
    throw new AiRouterError("No AI provider key configured.", "NO_PROVIDER_CONFIGURED", 503);
  }
  const order: AiProvider[] =
    options.images.length > MAX_GROQ_VISION_IMAGES
      ? providers.gemini
        ? ["gemini"]
        : ["groq"]
      : resolveOrder(options.preferredProvider ?? "gemini", providers);
  const fetchImpl = options.fetchImpl ?? fetch;
  const prompt = options.prompt ?? DEFAULT_OCR_PROMPT;
  const maxTokens = options.maxTokens ?? 2048;

  const { result, fallbackUsed } = await runWithFallback(order, async (provider) => {
    if (provider === "groq") {
      const cfg = providers.groq!;
      const imgs = options.images.slice(0, MAX_GROQ_VISION_IMAGES);
      const res = await callGroqChat({
        apiKey: cfg.apiKey,
        model: cfg.visionModel,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              ...imgs.map((img) => ({
                type: "image_url",
                image_url: {
                  url: `data:${img.mimeType};base64,${Buffer.from(img.bytes).toString("base64")}`,
                },
              })),
            ],
          },
        ],
        temperature: 0,
        maxTokens,
        fetchImpl,
      });
      return { text: res.text, provider, model: cfg.visionModel, usage: res.usage };
    }
    const cfg = providers.gemini!;
    const res = await callGeminiGenerate({
      apiKey: cfg.apiKey,
      model: cfg.model,
      parts: [
        { text: prompt },
        ...options.images.map((img) => ({
          inlineData: { mimeType: img.mimeType, data: Buffer.from(img.bytes).toString("base64") },
        })),
      ],
      temperature: 0,
      maxTokens,
      fetchImpl,
    });
    return { text: res.text, provider, model: cfg.model, usage: res.usage };
  });

  return { ...result, fallbackUsed };
}
