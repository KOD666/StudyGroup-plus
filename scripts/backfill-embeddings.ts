/**
 * CLI wrapper to backfill pgvector embeddings on `asset_chunks` where `embedding IS NULL`.
 *
 * Usage:
 *   node --env-file=.env.local scripts/backfill-embeddings.ts [--batch-size=50] [--max-batches=20] [--dry-run]
 */

import { neon } from "@neondatabase/serverless";
import {
  EMBEDDING_BATCH_SIZE,
  embedTexts,
  isEmbeddingsEnabled,
  runEmbeddingBackfillLoop,
  type BackfillChunkRow,
} from "../lib/rag/embeddings.ts";

function parseIntArg(prefix: string): number | undefined {
  const arg = process.argv.slice(2).find((a) => a.startsWith(prefix));
  if (!arg) return undefined;
  const parsed = Number.parseInt(arg.slice(prefix.length), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.info(
      "Usage: node --env-file=.env.local scripts/backfill-embeddings.ts [--batch-size=50] [--max-batches=N] [--dry-run]"
    );
    return;
  }

  const dryRun = args.includes("--dry-run");
  const batchSize = parseIntArg("--batch-size=") ?? EMBEDDING_BATCH_SIZE;
  const maxBatches = parseIntArg("--max-batches=");

  if (!dryRun && !isEmbeddingsEnabled()) {
    console.info(
      JSON.stringify({
        event: "embeddings_backfill_skipped",
        reason:
          process.env.DISABLE_GEMINI_EMBEDDINGS === "true"
            ? "disabled_by_env"
            : "missing_gemini_api_key",
      })
    );
    return;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("DATABASE_URL is not configured.");
    process.exitCode = 1;
    return;
  }

  const sql = neon(databaseUrl);

  if (dryRun) {
    const countRows = (await sql`
      SELECT COUNT(*)::int AS missing_count
      FROM asset_chunks
      WHERE embedding IS NULL
    `) as Array<{ missing_count: number }>;
    console.info(
      JSON.stringify({
        event: "embeddings_backfill_dry_run",
        missingCount: countRows[0]?.missing_count ?? 0,
        embeddingsEnabled: isEmbeddingsEnabled(),
      })
    );
    return;
  }

  const result = await runEmbeddingBackfillLoop({
    batchSize,
    maxBatches,
    embedChunks: (texts) => embedTexts(texts, { taskType: "RETRIEVAL_DOCUMENT" }),
    fetchBatch: async (lastId, limit) => {
      const rows = lastId
        ? await sql`
            SELECT id, title, section, content
            FROM asset_chunks
            WHERE embedding IS NULL AND id > ${lastId}::uuid
            ORDER BY id ASC
            LIMIT ${limit}
          `
        : await sql`
            SELECT id, title, section, content
            FROM asset_chunks
            WHERE embedding IS NULL
            ORDER BY id ASC
            LIMIT ${limit}
          `;
      return rows as BackfillChunkRow[];
    },
    saveBatch: async (updates) => {
      const queries = updates.map(
        (u) => sql`
          UPDATE asset_chunks
          SET embedding = ${JSON.stringify(u.embedding)}::vector,
              updated_at = NOW()
          WHERE id = ${u.id}::uuid
        `
      );
      await sql.transaction(queries);
    },
  });

  console.info(
    JSON.stringify({
      event: "embeddings_backfill_finished",
      ...result,
    })
  );
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message.split(/\r?\n/)[0] : "Backfill failed";
  console.error(JSON.stringify({ event: "embeddings_backfill_error", error: message }));
  process.exitCode = 1;
});
