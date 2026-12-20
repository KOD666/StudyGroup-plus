export type AiProvider = "groq" | "gemini";

export interface AiTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface StructuredJsonOptions {
  systemPrompt: string;
  userPrompt: string;
  preferredProvider?: AiProvider;
  temperature?: number;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

export interface StructuredJsonResult<T = unknown> {
  data: T;
  rawText: string;
  provider: AiProvider;
  model: string;
  usage: AiTokenUsage;
  fallbackUsed: boolean;
}

export interface VisionOcrOptions {
  images: Array<{ bytes: Uint8Array; mimeType: string }>;
  prompt?: string;
  preferredProvider?: AiProvider;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

export interface VisionOcrResult {
  text: string;
  provider: AiProvider;
  model: string;
  usage: AiTokenUsage;
  fallbackUsed: boolean;
}

export class AiRouterError extends Error {
  readonly code: "NO_PROVIDER_CONFIGURED" | "RATE_LIMITED" | "PROVIDER_ERROR" | "INVALID_JSON";
  readonly status: number;

  constructor(
    message: string,
    code: AiRouterError["code"] = "PROVIDER_ERROR",
    status = 502
  ) {
    super(message);
    this.name = "AiRouterError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Neutralizes embedded untrusted fence markers (`--- UNTRUSTED` / `--- END UNTRUSTED`)
 * inside external text before wrapping it in prompt delimiters.
 */
export function sanitizeUntrustedDelimiterText(text: string): string {
  return text.replace(/-{2,}\s*(?:END\s+)?UNTRUSTED\b/gi, "[filtered-delimiter]");
}
