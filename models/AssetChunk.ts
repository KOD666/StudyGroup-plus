import {
  pgTable,
  uuid,
  text,
  varchar,
  integer,
  timestamp,
  index,
  vector,
} from "drizzle-orm/pg-core";
import { assets } from "./Asset";
import { groups } from "./Group";

export const assetChunks = pgTable(
  "asset_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    assetId: uuid("asset_id")
      .references(() => assets.id, { onDelete: "cascade" })
      .notNull(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    title: text("title").notNull(),
    section: text("section").notNull(),
    pageStart: integer("page_start"),
    pageEnd: integer("page_end"),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenEstimate: integer("token_estimate").notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    // 768-dim MRL embedding from gemini-embedding-001; nullable so keyword search still works if disabled/failing.
    // Source: https://neon.com/docs/extensions/pgvector
    embedding: vector("embedding", { dimensions: 768 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("asset_chunks_asset_order_idx").on(table.assetId, table.chunkIndex),
    index("asset_chunks_group_idx").on(table.groupId),
    // HNSW index with cosine distance operator class (vector_cosine_ops) for pgvector similarity search.
    // Source: https://neon.com/docs/extensions/pgvector
    index("asset_chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops")
    ),
  ]
);

export type AssetChunk = typeof assetChunks.$inferSelect;
export type NewAssetChunk = typeof assetChunks.$inferInsert;
