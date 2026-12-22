import { type AiProvider, AiRouterError, type AiTokenUsage } from "./types.ts";

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

export interface ProviderCallResult {
  text: string;
  usage: AiTokenUsage;
}

async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  provider: AiProvider
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new AiRouterError(`Provider ${provider} request failed.`, "PROVIDER_ERROR", 502);
  }
  if (!res.ok) {
    if (res.status === 429) {
      throw new AiRouterError(`Provider ${provider} rate limited.`, "RATE_LIMITED", 429);
    }
    throw new AiRouterError(
      `Provider ${provider} failed with status ${res.status}.`,
      "PROVIDER_ERROR",
      res.status
    );
  }
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new AiRouterError(
      `Provider ${provider} returned malformed response.`,
      "PROVIDER_ERROR",
      502
    );
  }
}

export async function callGroqChat(params: {
  apiKey: string;
  model: string;
  messages: unknown[];
  temperature: number;
  maxTokens: number;
  jsonMode?: boolean;
  fetchImpl: typeof fetch;
}): Promise<ProviderCallResult> {
  const payload = await postJson(
    params.fetchImpl,
    GROQ_CHAT_URL,
    { Authorization: `Bearer ${params.apiKey}` },
    {
      model: params.model,
      messages: params.messages,
      ...(params.jsonMode ? { response_format: { type: "json_object" } } : {}),
      temperature: params.temperature,
      max_tokens: params.maxTokens,
    },
    "groq"
  );
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const first = choices[0] as { message?: { content?: unknown } } | undefined;
  const u = (payload.usage ?? {}) as {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  return {
    text: typeof first?.message?.content === "string" ? first.message.content : "",
    usage: {
      promptTokens: u.prompt_tokens ?? 0,
      completionTokens: u.completion_tokens ?? 0,
      totalTokens: u.total_tokens ?? 0,
    },
  };
}

export async function callGeminiGenerate(params: {
  apiKey: string;
  model: string;
  systemInstruction?: string;
  parts: unknown[];
  temperature: number;
  maxTokens: number;
  jsonMode?: boolean;
  fetchImpl: typeof fetch;
}): Promise<ProviderCallResult> {
  const url = `${GEMINI_BASE_URL}/${params.model}:generateContent`;
  const payload = await postJson(
    params.fetchImpl,
    url,
    { "x-goog-api-key": params.apiKey },
    {
      ...(params.systemInstruction
        ? { systemInstruction: { parts: [{ text: params.systemInstruction }] } }
        : {}),
      contents: [{ role: "user", parts: params.parts }],
      generationConfig: {
        temperature: params.temperature,
        maxOutputTokens: params.maxTokens,
        ...(params.jsonMode ? { responseMimeType: "application/json" } : {}),
      },
    },
    "gemini"
  );
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const first = candidates[0] as { content?: { parts?: Array<{ text?: unknown }> } } | undefined;
  const parts = Array.isArray(first?.content?.parts) ? first.content.parts : [];
  const meta = (payload.usageMetadata ?? {}) as {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  return {
    text: parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join(""),
    usage: {
      promptTokens: meta.promptTokenCount ?? 0,
      completionTokens: meta.candidatesTokenCount ?? 0,
      totalTokens: meta.totalTokenCount ?? 0,
    },
  };
}
