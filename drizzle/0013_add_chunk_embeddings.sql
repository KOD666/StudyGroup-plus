CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
ALTER TABLE "asset_chunks" ADD COLUMN "embedding" vector(768);--> statement-breakpoint
CREATE INDEX "asset_chunks_embedding_hnsw_idx" ON "asset_chunks" USING hnsw ("embedding" vector_cosine_ops);