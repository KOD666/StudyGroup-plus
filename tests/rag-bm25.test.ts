import { describe, it, expect } from "vitest";
import {
  tokenizeForBm25,
  rankChunksWithBm25,
  type Bm25ChunkInput,
} from "@/lib/rag/bm25";

describe("tokenizeForBm25", () => {
  it("lowercases text, drops stopwords, and strips outer punctuation", () => {
    const tokens = tokenizeForBm25(
      "The Graph is an algorithm for BFS & DFS, from a textbook."
    );
    expect(tokens).toEqual(["graph", "algorithm", "bfs", "dfs", "textbook"]);
  });

  it("preserves alphanumeric and internal /, -, +, _ domain tokens", () => {
    const tokens = tokenizeForBm25(
      "Compare TCP/IP, IL-6, I/O throughput, B+Tree, and snake_case_1."
    );
    expect(tokens).toEqual([
      "compare",
      "tcp/ip",
      "il-6",
      "i/o",
      "throughput",
      "b+tree",
      "snake_case_1",
    ]);
  });

  it("strips leading and trailing symbol characters from tokens", () => {
    const tokens = tokenizeForBm25(
      '"--il-6--" (/tcp/ip/) +b+tree+ --- +++ ___'
    );
    expect(tokens).toEqual(["il-6", "tcp/ip", "b+tree"]);
  });

  it("returns empty array for empty, punctuation-only, or stopword-only text", () => {
    expect(tokenizeForBm25("")).toEqual([]);
    expect(tokenizeForBm25("   --- / + _ !? ")).toEqual([]);
    expect(
      tokenizeForBm25("the is are was were a an and or of to in on for with by")
    ).toEqual([]);
  });
});

describe("rankChunksWithBm25", () => {
  const corpus: Bm25ChunkInput[] = [
    {
      id: "c1",
      title: "Networking Lecture",
      section: "Transport Layer",
      content: "UDP provides connectionless datagrams without congestion control.",
    },
    {
      id: "c2",
      title: "Networking Lecture",
      section: "TCP/IP Stack",
      content:
        "TCP/IP uses three-way handshake, congestion window, and reliable I/O.",
    },
    {
      id: "c3",
      title: "Database Internals",
      section: "Indexing",
      content:
        "A B+Tree keeps all values in leaf nodes for fast range scans and I/O.",
    },
    {
      id: "c4",
      title: "Immunology Notes",
      section: "Cytokines",
      content: "IL-6 mediates acute-phase inflammatory signaling.",
    },
  ];

  it("ranks exact domain-token matches highest", () => {
    const tcpResults = rankChunksWithBm25("tcp/ip congestion", corpus);
    expect(tcpResults.length).toBeGreaterThan(0);
    expect(tcpResults[0]?.chunk.id).toBe("c2");
    expect(tcpResults[0]?.score).toBeGreaterThan(0);

    const bioResults = rankChunksWithBm25("IL-6 signaling", corpus);
    expect(bioResults).toHaveLength(1);
    expect(bioResults[0]?.chunk.id).toBe("c4");

    const dbResults = rankChunksWithBm25("b+tree range", corpus);
    expect(dbResults[0]?.chunk.id).toBe("c3");
  });

  it("lightly includes title and section tokens in scoring", () => {
    const chunks: Bm25ChunkInput[] = [
      {
        id: "body-only",
        title: "General Notes",
        section: "Misc",
        content: "Photosynthesis converts light energy into glucose.",
      },
      {
        id: "section-match",
        title: "Biology",
        section: "Photosynthesis",
        content: "Photosynthesis converts light energy into glucose.",
      },
    ];
    const results = rankChunksWithBm25("photosynthesis", chunks);
    expect(results).toHaveLength(2);
    expect(results[0]?.chunk.id).toBe("section-match");
    expect(results[0]?.score).toBeGreaterThan(results[1]!.score);
  });

  it("respects topK default (5) and custom topK", () => {
    const manyChunks: Bm25ChunkInput[] = Array.from({ length: 8 }, (_, i) => ({
      id: `chunk-${i}`,
      content: `eigenvalue decomposition step ${i} ${i === 6 ? "eigenvalue" : ""}`,
    }));

    expect(rankChunksWithBm25("eigenvalue", manyChunks)).toHaveLength(5);
    const top2 = rankChunksWithBm25("eigenvalue", manyChunks, { topK: 2 });
    expect(top2).toHaveLength(2);
    expect(top2[0]?.chunk.id).toBe("chunk-6");
  });

  it("filters out zero-score chunks and breaks ties by input order", () => {
    const tied: Bm25ChunkInput[] = [
      { id: "first", content: "mutex lock synchronization" },
      { id: "unrelated", content: "mitochondria powerhouse" },
      { id: "second", content: "mutex lock synchronization" },
    ];
    const results = rankChunksWithBm25("mutex", tied);
    expect(results.map((r) => r.chunk.id)).toEqual(["first", "second"]);
    expect(results[0]?.score).toBe(results[1]?.score);
  });

  it("returns empty array for empty query, empty corpus, or zero matches", () => {
    expect(rankChunksWithBm25("", corpus)).toEqual([]);
    expect(rankChunksWithBm25("the and of", corpus)).toEqual([]);
    expect(rankChunksWithBm25("tcp/ip", [])).toEqual([]);
    expect(rankChunksWithBm25("quantum entanglement", corpus)).toEqual([]);
  });
});
