import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../models";
import { users, groups, assets, assetChunks } from "../models";
import { extractPdfTextWithOcr } from "../lib/ocr/extract-text";
import { chunkPages, estimateTokens } from "../lib/rag/chunker";
import { rankChunksWithBm25 } from "../lib/rag/bm25";

const QUERIES = [
  "cyber threat intelligence lifecycle stages",
  "indicator of compromise vs indicator of attack",
  "MITRE ATT&CK framework tactics and techniques",
  "threat hunting hypothesis driven investigation",
  "diamond model of intrusion analysis",
  "cyber kill chain reconnaissance weaponization",
  "STIX and TAXII threat sharing protocols",
  "open source intelligence OSINT collection",
  "strategic vs tactical vs operational intelligence",
  "malware analysis static vs dynamic",
  "phishing social engineering detection",
  "zero day vulnerability exploit mitigation",
  "SIEM log correlation incident response",
  "dark web monitoring threat actors",
  "attribution challenges APT groups",
  "risk assessment likelihood impact matrix",
  "YARA rules signature detection",
  "ransomware encryption lateral movement",
  "pivot analysis network telemetry",
  "TLP traffic light protocol sharing",
];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

async function main() {
  const pdfPath = path.resolve(
    process.cwd(),
    "assets/Notes/CTI Mid + Endsem IMP.pdf"
  );
  const pdfBytes = new Uint8Array(fs.readFileSync(pdfPath));
  const contentHash = crypto.createHash("sha256").update(pdfBytes).digest("hex");

  const heapBefore = process.memoryUsage().heapUsed;
  let peakHeapUsed = heapBefore;
  const recordPeakHeap = () => {
    peakHeapUsed = Math.max(peakHeapUsed, process.memoryUsage().heapUsed);
  };
  const t0 = performance.now();

  const extracted = await extractPdfTextWithOcr(pdfBytes);
  recordPeakHeap();
  const chunks = chunkPages(extracted.pages, {
    assetId: "00000000-0000-4000-8000-000000000001",
    groupId: "00000000-0000-4000-8000-000000000002",
    title: "CTI Mid + Endsem IMP.pdf",
  });
  recordPeakHeap();

  // Measure real Neon PostgreSQL insert & stored byte size inside a temporary row lifecycle
  let neonStoredBytes: number | null = null;
  let dbInsertMs = 0;

  if (process.env.DATABASE_URL) {
    const sql = neon(process.env.DATABASE_URL);
    const db = drizzle(sql, { schema });
    const benchClerkId = `bench_${Date.now()}`;
    const [benchUser] = await db
      .insert(users)
      .values({
        clerkId: benchClerkId,
        name: "Benchmark Runner",
        email: `${benchClerkId}@bench.local`,
      })
      .returning();

    if (benchUser) {
      const [benchGroup] = await db
        .insert(groups)
        .values({
          name: "__benchmark_tmp__",
          code: `B${String(Date.now()).slice(-5)}`,
          creatorId: benchUser.id,
        })
        .returning();

      if (benchGroup) {
        const [benchAsset] = await db
          .insert(assets)
          .values({
            groupId: benchGroup.id,
            uploaderId: benchUser.id,
            title: "CTI Mid + Endsem IMP.pdf",
            fileType: "pdf",
            sizeBytes: pdfBytes.byteLength,
            r2Key: `bench/${benchClerkId}.pdf`,
          })
          .returning();

        if (benchAsset) {
          const tDb0 = performance.now();
          for (let i = 0; i < chunks.length; i += 100) {
            const batch = chunks.slice(i, i + 100).map((c) => ({
              ...c,
              assetId: benchAsset.id,
              groupId: benchGroup.id,
              contentHash,
            }));
            await db.insert(assetChunks).values(batch);
          }
          dbInsertMs = performance.now() - tDb0;

          const sizeRows = await sql`
            SELECT COALESCE(SUM(pg_column_size(asset_chunks.*)), 0)::bigint AS row_bytes
            FROM asset_chunks
            WHERE asset_id = ${benchAsset.id};
          `;
          neonStoredBytes = Number(sizeRows[0]?.row_bytes ?? 0);
        }

        await db.delete(groups).where(eq(groups.id, benchGroup.id));
      }
      await db.delete(users).where(eq(users.id, benchUser.id));
    }
  }

  const indexTimeMs = Number((performance.now() - t0).toFixed(2));
  recordPeakHeap();
  const heapUsedBytes = peakHeapUsed;

  // Measure BM25 search latency across 20 queries
  const bm25Input = chunks.map((c, idx) => ({
    id: `chunk-${idx}`,
    content: c.content,
    section: c.section,
    title: c.title,
  }));

  const searchTimes: number[] = [];
  const groqCallTokens: number[] = [];

  for (const query of QUERIES) {
    const ts0 = performance.now();
    const hits = rankChunksWithBm25(query, bm25Input, { topK: 5 });
    searchTimes.push(performance.now() - ts0);

    const contextPayload = hits
      .map((h) => `[${h.chunk.section}]\n${h.chunk.content}`)
      .join("\n\n");
    const systemPromptChars = 420; // Untrusted-context & JSON schema instructions
    groqCallTokens.push(
      estimateTokens(contextPayload + query) + Math.ceil(systemPromptChars / 4)
    );
  }

  const searchTimeMsMedian = Number(median(searchTimes).toFixed(3));
  const tokensPerGroqCallAvg = Math.round(
    groqCallTokens.reduce((a, b) => a + b, 0) / groqCallTokens.length
  );

  const benchmark = {
    sourceAssetTitle: "CTI Mid + Endsem IMP.pdf",
    pageCount: extracted.numPages,
    chunkCount: chunks.length,
    indexTimeMs,
    dbInsertMs: Number(dbInsertMs.toFixed(2)),
    searchTimeMsMedian,
    heapUsedBytes,
    neonStoredBytes,
    tokensPerGroqCallAvg,
  };

  const outPath = path.resolve(
    process.cwd(),
    "evals/data/benchmark-measured.json"
  );
  fs.writeFileSync(outPath, JSON.stringify(benchmark, null, 2) + "\n", "utf-8");
  console.log("Measured benchmark:", benchmark);
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
