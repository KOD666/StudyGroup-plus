// Gemini REST Embeddings API client & pgvector backfill loop.
// Sources:
// - https://ai.google.dev/gemini-api/docs/embeddings
// - https://neon.com/docs/extensions/pgvector

export const EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_BATCH_SIZE = 50;
export const MAX_EMBEDDING_TEXT_CHARS = 6000;

const GEMINI_EMBEDDINGS_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/models";
const EMBEDDING_REQUEST_TIMEOUT_MS = 25_000;

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export interface EmbedTextsOptions {
  taskType?: EmbeddingTaskType;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export interface BackfillChunkRow {
  id: string;
  title: string;
  section: string;
  content: string;
}

export interface BackfillEmbeddingUpdate {
  id: string;
  embedding: number[];
}

export interface BackfillEmbeddingsResult {
  scanned: number;
  updated: number;
  failed: number;
  batches: number;
  stoppedReason: "completed" | "disabled" | "max_batches" | "embed_failed";
}

function logEmbeddingWarning(payload: {
  reason: "network_error" | "rate_limited" | "http_error" | "invalid_response";
  status?: number;
  batchIndex: number;
  batchSize: number;
}): void {
  console.warn(
    JSON.stringify({
      event: "gemini_embeddings_failed",
      ...payload,
    })
  );
}

/**
 * Returns true when Gemini embeddings are enabled and `GEMINI_API_KEY` is configured.
 * Set `DISABLE_GEMINI_EMBEDDINGS=true` to opt out cleanly without disabling keyword search.
 */
export function isEmbeddingsEnabled(): boolean {
  if (process.env.DISABLE_GEMINI_EMBEDDINGS === "true") {
    return false;
  }
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** Formats a chunk's metadata and text consistently for embedding generation. */
export function formatChunkEmbeddingText(chunk: {
  title?: string | null;
  section?: string | null;
  content: string;
}): string {
  const header = [chunk.title?.trim(), chunk.section?.trim()]
    .filter((part): part is string => Boolean(part))
    .join(" — ");
  return header ? `${header}\n${chunk.content}` : chunk.content;
}

/** Caps embedding input length to keep batch requests well within token limits. */
export function truncateEmbeddingText(
  text: string,
  maxChars = MAX_EMBEDDING_TEXT_CHARS
): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return " ";
  }
  return trimmed.length > maxChars ? trimmed.slice(0, maxChars) : trimmed;
}

function isValidEmbeddingVector(values: unknown): values is number[] {
  return (
    Array.isArray(values) &&
    values.length === EMBEDDING_DIMENSIONS &&
    values.every((v) => typeof v === "number" && Number.isFinite(v))
  );
}

/**
 * Generates 768-dimensional MRL embeddings via Gemini's `batchEmbedContents` endpoint.
 * Never throws or leaks API keys or text content; returns `null` when disabled,
 * unconfigured, rate-limited, or failing so keyword search continues uninterrupted.
 */
export async function embedTexts(
  texts: string[],
  options?: EmbedTextsOptions
): Promise<number[][] | null> {
  if (texts.length === 0) {
    return [];
  }
  if (process.env.DISABLE_GEMINI_EMBEDDINGS === "true") {
    return null;
  }

  const apiKey = (options?.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey) {
    return null;
  }

  const model =
    (options?.model ?? process.env.GEMINI_EMBEDDING_MODEL ?? DEFAULT_GEMINI_EMBEDDING_MODEL).trim() ||
    DEFAULT_GEMINI_EMBEDDING_MODEL;
  const taskType: EmbeddingTaskType = options?.taskType ?? "RETRIEVAL_DOCUMENT";
  const fetchImpl = options?.fetchImpl ?? fetch;
  const endpoint = `${GEMINI_EMBEDDINGS_BASE_URL}/${encodeURIComponent(model)}:batchEmbedContents`;

  const allVectors: number[][] = [];

  for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
    const batchIndex = Math.floor(start / EMBEDDING_BATCH_SIZE);

    let res: Response;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          requests: batch.map((text) => ({
            model: `models/${model}`,
            content: {
              parts: [{ text: truncateEmbeddingText(text) }],
            },
            taskType,
            outputDimensionality: EMBEDDING_DIMENSIONS,
          })),
        }),
        signal: AbortSignal.timeout(EMBEDDING_REQUEST_TIMEOUT_MS),
      });
    } catch {
      logEmbeddingWarning({
        reason: "network_error",
        batchIndex,
        batchSize: batch.length,
      });
      return null;
    }

    if (!res.ok) {
      logEmbeddingWarning({
        reason: res.status === 429 ? "rate_limited" : "http_error",
        status: res.status,
        batchIndex,
        batchSize: batch.length,
      });
      return null;
    }

    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      logEmbeddingWarning({
        reason: "invalid_response",
        batchIndex,
        batchSize: batch.length,
      });
      return null;
    }

    const rawEmbeddings = (payload as { embeddings?: unknown })?.embeddings;
    if (!Array.isArray(rawEmbeddings) || rawEmbeddings.length !== batch.length) {
      logEmbeddingWarning({
        reason: "invalid_response",
        batchIndex,
        batchSize: batch.length,
      });
      return null;
    }

    for (const item of rawEmbeddings) {
      const values = (item as { values?: unknown })?.values;
      if (!isValidEmbeddingVector(values)) {
        logEmbeddingWarning({
          reason: "invalid_response",
          batchIndex,
          batchSize: batch.length,
        });
        return null;
      }
      allVectors.push(values);
    }
  }

  return allVectors;
}

/** Generates a 768-dimensional query embedding using `RETRIEVAL_QUERY` task type. */
export async function embedQuery(
  query: string,
  options?: Omit<EmbedTextsOptions, "taskType">
): Promise<number[] | null> {
  const trimmed = query.trim();
  if (!trimmed) {
    return null;
  }
  const vectors = await embedTexts([trimmed], {
    ...options,
    taskType: "RETRIEVAL_QUERY",
  });
  return vectors?.[0] ?? null;
}

/**
 * Shared keyset-paginated backfill driver used by both `backfillMissingChunkEmbeddings`
 * and the CLI backfill script.
 */
export async function runEmbeddingBackfillLoop(params: {
  batchSize?: number;
  maxBatches?: number;
  fetchBatch: (
    lastId: string | null,
    limit: number
  ) => Promise<BackfillChunkRow[]>;
  saveBatch: (updates: BackfillEmbeddingUpdate[]) => Promise<void>;
  embedChunks: (texts: string[]) => Promise<Array<number[] | null> | null>;
}): Promise<BackfillEmbeddingsResult> {
  const batchSize = Math.max(1, params.batchSize ?? EMBEDDING_BATCH_SIZE);
  const maxBatches = params.maxBatches ?? Number.POSITIVE_INFINITY;

  let scanned = 0;
  let updated = 0;
  let failed = 0;
  let batches = 0;
  let lastId: string | null = null;

  while (batches < maxBatches) {
    const rows = await params.fetchBatch(lastId, batchSize);
    if (rows.length === 0) {
      return {
        scanned,
        updated,
        failed,
        batches,
        stoppedReason: "completed",
      };
    }

    scanned += rows.length;
    batches += 1;
    lastId = rows[rows.length - 1]!.id;

    let vectors: Array<number[] | null> | null = null;
    try {
      vectors = await params.embedChunks(rows.map(formatChunkEmbeddingText));
    } catch {
      vectors = null;
    }

    if (!Array.isArray(vectors)) {
      failed += rows.length;
      return {
        scanned,
        updated,
        failed,
        batches,
        stoppedReason: "embed_failed",
      };
    }

    const updates: BackfillEmbeddingUpdate[] = [];
    for (let i = 0; i < rows.length; i++) {
      const vec = vectors[i];
      if (isValidEmbeddingVector(vec)) {
        updates.push({ id: rows[i]!.id, embedding: vec });
      } else {
        failed += 1;
      }
    }

    if (updates.length > 0) {
      await params.saveBatch(updates);
      updated += updates.length;
    }

    if (rows.length < batchSize) {
      return {
        scanned,
        updated,
        failed,
        batches,
        stoppedReason: "completed",
      };
    }
  }

  return {
    scanned,
    updated,
    failed,
    batches,
    stoppedReason: "max_batches",
  };
}
