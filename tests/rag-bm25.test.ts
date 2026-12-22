import { describe, it, expect } from "vitest";
import {
  tokenizeForBm25,
  stemToken,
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
      "TCP/IP, IL-6, I/O throughput, B+Tree, C++, CI/CD, Type-1, HTTP/2, and snake_case_1."
    );
    expect(tokens).toEqual([
      "tcp/ip",
      "il-6",
      "i/o",
      "throughput",
      "b+tree",
      "c++",
      "ci/cd",
      "type-1",
      "http/2",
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

describe("R4: stemming, question stopwords, and Unicode tokenization", () => {
  it("stems 'threat actor', 'threat actors', and 'threat actor(s)' identically and retrieves across variants", () => {
    const base = tokenizeForBm25("threat actor");
    const plural = tokenizeForBm25("threat actors");
    const optionalPlural = tokenizeForBm25("threat actor(s)");

    expect(base).toEqual(["threat", "actor"]);
    expect(plural).toEqual(base);
    expect(optionalPlural).toEqual(base);

    const chunks: Bm25ChunkInput[] = [
      { id: "singular", content: "A threat actor exploits misconfigurations." },
      { id: "plural", content: "External threat actors target weak credentials." },
      { id: "unrelated", content: "Database normalization reduces redundancy." },
    ];

    const fromSingular = rankChunksWithBm25("threat actor", chunks);
    expect(fromSingular.map((r) => r.chunk.id)).toEqual(["singular", "plural"]);

    const fromPlural = rankChunksWithBm25("threat actors", chunks);
    expect(fromPlural.map((r) => r.chunk.id)).toEqual(["singular", "plural"]);

    const fromOptPlural = rankChunksWithBm25("threat actor(s)", chunks);
    expect(fromOptPlural.map((r) => r.chunk.id)).toEqual(["singular", "plural"]);
  });

  it("aligns common English inflections while preserving technical terms and -ss/-us/-is endings", () => {
    expect(new Set(["sandbox", "sandboxes", "sandboxed", "sandboxing"].map(stemToken)).size).toBe(1);
    expect(new Set(["process", "processes", "processed", "processing"].map(stemToken)).size).toBe(1);
    expect(new Set(["virtualize", "virtualized", "virtualizing", "virtualization"].map(stemToken)).size).toBe(1);
    expect(new Set(["encrypt", "encrypted", "encrypting", "encryption"].map(stemToken)).size).toBe(1);
    expect(stemToken("hypervisors")).toBe(stemToken("hypervisor"));
    expect(stemToken("vulnerabilities")).toBe(stemToken("vulnerability"));
    expect(stemToken("statuses")).toBe(stemToken("status"));
    expect(stemToken("viruses")).toBe(stemToken("virus"));
    expect(stemToken("focused")).toBe(stemToken("focus"));

    const preserved = [
      "dns",
      "xss",
      "tls",
      "os",
      "ai",
      "vm",
      "cc",
      "sql",
      "iaas",
      "saas",
      "paas",
      "https",
      "ddos",
      "rbac",
      "mac",
      "c++",
      "ci/cd",
      "http/2",
      "analysis",
      "basis",
    ];
    for (const term of preserved) {
      expect(tokenizeForBm25(term)).toEqual([term]);
    }
  });

  it("strips question and conversational stopwords without dropping short technical acronyms", () => {
    expect(tokenizeForBm25("How does TLS compare to SSH?")).toEqual(["tls", "ssh"]);
    expect(tokenizeForBm25("Explain what OS and VM isolation is")).toEqual([
      "os",
      "vm",
      "isol",
    ]);
    expect(
      tokenizeForBm25("Describe the differences between IaaS, PaaS, and SaaS")
    ).toEqual(["iaas", "paas", "saas"]);
    expect(tokenizeForBm25("List SQL and AI risks using RBAC")).toEqual([
      "sql",
      "ai",
      "risk",
      "rbac",
    ]);

    const chunks: Bm25ChunkInput[] = [
      {
        id: "target",
        content: "Sandbox isolation restricts untrusted code execution.",
      },
      {
        id: "fluff",
        content:
          "Explain how to compare and describe the differences between many things.",
      },
    ];
    const results = rankChunksWithBm25(
      "How does sandboxing work and explain what differences exist?",
      chunks
    );
    expect(results.map((r) => r.chunk.id)).toEqual(["target"]);
  });

  it("preserves Unicode accented Latin and non-Latin letters with NFKC normalization", () => {
    expect(tokenizeForBm25("CAFÉ naïve résumé über")).toEqual([
      "café",
      "naïve",
      "résumé",
      "über",
    ]);
    expect(tokenizeForBm25("cafe\u0301")).toEqual(["café"]);
    expect(tokenizeForBm25("Greek αβγ ΣΩ, Hindi हिन्दी, Arabic تشفير, CJK 暗号")).toEqual([
      "greek",
      "αβγ",
      "σω",
      "hindi",
      "हिन्दी",
      "arab",
      "تشفير",
      "cjk",
      "暗号",
    ]);

    const unicodeChunks: Bm25ChunkInput[] = [
      { id: "u1", content: "Résumé parsing and café Wi-Fi security." },
      { id: "u2", content: "Encryption in Arabic تشفير and Japanese 暗号." },
    ];
    expect(rankChunksWithBm25("cafe\u0301", unicodeChunks)[0]?.chunk.id).toBe("u1");
    expect(rankChunksWithBm25("تشفير", unicodeChunks)[0]?.chunk.id).toBe("u2");
  });
});
