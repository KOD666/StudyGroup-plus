import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type {
  RetrievalGoldItem,
  PaperGold,
  GradingGoldItem,
  AcronymSpotCheckItem,
} from "@/evals/lib/types";
import {
  randomTopicsBaseline,
  frequencyCountBaseline,
  scoreTopicCoverage,
  randomRetrievalBaseline,
} from "@/evals/lib/baselines";

const DATA_DIR = path.resolve(__dirname, "../evals/data");

function readTemplateJson<T>(filename: string): T {
  const filePath = path.join(DATA_DIR, filename);
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw) as T;
}

describe("Eval dataset templates", () => {
  it("retrieval.template.json matches RetrievalGoldItem[] format with placeholder data", () => {
    const items = readTemplateJson<RetrievalGoldItem[]>("retrieval.template.json");
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThanOrEqual(1);

    for (const item of items) {
      expect(typeof item.id).toBe("string");
      expect(item.id.length).toBeGreaterThan(0);
      expect(typeof item.subject).toBe("string");
      expect(typeof item.question).toBe("string");
      expect(Array.isArray(item.relevantTargets)).toBe(true);
      expect(item.relevantTargets.length).toBeGreaterThanOrEqual(1);

      for (const target of item.relevantTargets) {
        expect(typeof target.assetTitle).toBe("string");
        expect(typeof target.page).toBe("number");
        expect(Number.isInteger(target.page)).toBe(true);
        expect(target.page).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("papers.template.json matches PaperGold[] format", () => {
    const papers = readTemplateJson<PaperGold[]>("papers.template.json");
    expect(Array.isArray(papers)).toBe(true);
    expect(papers.length).toBeGreaterThanOrEqual(1);

    for (const paper of papers) {
      expect(typeof paper.paperId).toBe("string");
      expect(typeof paper.subject).toBe("string");
      expect(typeof paper.year).toBe("number");
      expect(Array.isArray(paper.questions)).toBe(true);
      expect(paper.questions.length).toBeGreaterThanOrEqual(1);

      for (const q of paper.questions) {
        expect(typeof q.questionId).toBe("string");
        expect(typeof q.text).toBe("string");
        expect(typeof q.marks).toBe("number");
        expect(q.marks).toBeGreaterThan(0);
        expect(typeof q.topic).toBe("string");
      }
    }
  });

  it("grading.template.json matches GradingGoldItem[] format and includes an isJunk example", () => {
    const items = readTemplateJson<GradingGoldItem[]>("grading.template.json");
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThanOrEqual(2);

    const hasJunk = items.some((item) => item.isJunk === true);
    expect(hasJunk).toBe(true);

    for (const item of items) {
      expect(typeof item.id).toBe("string");
      expect(typeof item.subject).toBe("string");
      expect(typeof item.question).toBe("string");
      expect(typeof item.maxMarks).toBe("number");
      expect(Array.isArray(item.studentBullets)).toBe(true);
      expect(typeof item.humanScore).toBe("number");
      expect(item.humanScore).toBeGreaterThanOrEqual(0);
      expect(item.humanScore).toBeLessThanOrEqual(item.maxMarks);
      expect(Array.isArray(item.points)).toBe(true);
      expect(item.points.length).toBeGreaterThanOrEqual(1);

      for (const point of item.points) {
        expect(typeof point.pointId).toBe("string");
        expect(typeof point.text).toBe("string");
        expect(typeof point.hit).toBe("boolean");
      }
    }
  });

  it("acronyms.template.json matches AcronymSpotCheckItem[] format", () => {
    const items = readTemplateJson<AcronymSpotCheckItem[]>("acronyms.template.json");
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThanOrEqual(1);

    for (const item of items) {
      expect(typeof item.id).toBe("string");
      expect(typeof item.acronym).toBe("string");
      expect(typeof item.expansion).toBe("string");
      expect(typeof item.assetTitle).toBe("string");
      expect(typeof item.page).toBe("number");
      expect(typeof item.correct).toBe("boolean");
      expect(typeof item.traceable).toBe("boolean");
    }
  });
});

describe("Non-AI baselines", () => {
  const samplePapers: PaperGold[] = [
    {
      paperId: "p1",
      subject: "CS",
      year: 2022,
      questions: [
        { questionId: "q1", text: "Q1", marks: 5, topic: "Trees" },
        { questionId: "q2", text: "Q2", marks: 5, topic: "Trees" },
        { questionId: "q3", text: "Q3", marks: 10, topic: "Graphs" },
        { questionId: "q4", text: "Q4", marks: 5, topic: "Hashing" },
      ],
    },
    {
      paperId: "p2",
      subject: "CS",
      year: 2023,
      questions: [
        { questionId: "q1", text: "Q1", marks: 10, topic: "Graphs" },
        { questionId: "q2", text: "Q2", marks: 5, topic: "Sorting" },
        { questionId: "q3", text: "Q3", marks: 5, topic: "Hashing" },
        { questionId: "q4", text: "Q4", marks: 5, topic: "Sorting" },
      ],
    },
    {
      paperId: "p3",
      subject: "CS",
      year: 2024,
      questions: [
        { questionId: "q1", text: "Q1", marks: 10, topic: "Graphs" },
        { questionId: "q2", text: "Q2", marks: 5, topic: "DP" },
      ],
    },
  ];

  describe("frequencyCountBaseline", () => {
    it("ranks topics by distinct paper count, then total question count, then alphabetical", () => {
      // Paper counts:
      // Graphs: 3 papers, 3 questions
      // Hashing: 2 papers, 2 questions
      // Sorting: 1 paper, 2 questions
      // Trees: 1 paper, 2 questions
      // DP: 1 paper, 1 question
      // Note: Sorting vs Trees tie on 1 paper and 2 questions -> alphabetical: Sorting before Trees
      const ranked = frequencyCountBaseline(samplePapers, 5);
      expect(ranked).toEqual(["Graphs", "Hashing", "Sorting", "Trees", "DP"]);
    });

    it("breaks ties on distinct paper count using total question count before alphabetical", () => {
      const papers: PaperGold[] = [
        {
          paperId: "a",
          subject: "Math",
          year: 2021,
          questions: [
            { questionId: "1", text: "A", marks: 5, topic: "Algebra" },
            { questionId: "2", text: "B1", marks: 5, topic: "Zebra" },
            { questionId: "3", text: "B2", marks: 5, topic: "Zebra" },
          ],
        },
      ];
      expect(frequencyCountBaseline(papers, 2)).toEqual(["Zebra", "Algebra"]);
    });

    it("respects topN and handles zero or empty input", () => {
      expect(frequencyCountBaseline(samplePapers, 2)).toEqual(["Graphs", "Hashing"]);
      expect(frequencyCountBaseline(samplePapers, 0)).toEqual([]);
      expect(frequencyCountBaseline([], 3)).toEqual([]);
    });
  });

  describe("randomTopicsBaseline", () => {
    it("is deterministic for a given seed and returns unique topics up to topN", () => {
      const run1 = randomTopicsBaseline(samplePapers, 3, 123);
      const run2 = randomTopicsBaseline(samplePapers, 3, 123);
      expect(run1).toEqual(run2);
      expect(run1).toHaveLength(3);
      expect(new Set(run1).size).toBe(3);

      const allTopics = new Set(["Trees", "Graphs", "Hashing", "Sorting", "DP"]);
      for (const topic of run1) {
        expect(allTopics.has(topic)).toBe(true);
      }
    });

    it("produces different orders across different seeds when topics exist", () => {
      const orders = new Set<string>();
      for (let seed = 1; seed <= 10; seed++) {
        orders.add(randomTopicsBaseline(samplePapers, 5, seed).join(","));
      }
      expect(orders.size).toBeGreaterThan(1);
    });

    it("caps at available unique topics and handles empty/non-positive topN", () => {
      expect(randomTopicsBaseline(samplePapers, 100, 7)).toHaveLength(5);
      expect(randomTopicsBaseline(samplePapers, 0, 7)).toEqual([]);
      expect(randomTopicsBaseline([], 3, 7)).toEqual([]);
    });
  });

  describe("scoreTopicCoverage", () => {
    it("computes coveredMarks, totalMarks, and coverageRatio", () => {
      const testPaper: PaperGold = {
        paperId: "test-1",
        subject: "CS",
        year: 2025,
        questions: [
          { questionId: "q1", text: "Q1", marks: 10, topic: "Graphs" },
          { questionId: "q2", text: "Q2", marks: 6, topic: "Hashing" },
          { questionId: "q3", text: "Q3", marks: 4, topic: "DP" },
        ],
      };

      const score = scoreTopicCoverage(testPaper, ["Graphs", "DP"]);
      expect(score).toEqual({
        coveredMarks: 14,
        totalMarks: 20,
        coverageRatio: 0.7,
      });
    });

    it("handles zero coverage and empty test paper safely", () => {
      const emptyPaper: PaperGold = {
        paperId: "empty",
        subject: "CS",
        year: 2025,
        questions: [],
      };
      expect(scoreTopicCoverage(emptyPaper, ["Graphs"])).toEqual({
        coveredMarks: 0,
        totalMarks: 0,
        coverageRatio: 0,
      });

      const nonEmpty: PaperGold = {
        paperId: "ne",
        subject: "CS",
        year: 2025,
        questions: [{ questionId: "q1", text: "Q1", marks: 8, topic: "Trees" }],
      };
      expect(scoreTopicCoverage(nonEmpty, ["Graphs"])).toEqual({
        coveredMarks: 0,
        totalMarks: 8,
        coverageRatio: 0,
      });
    });
  });

  describe("randomRetrievalBaseline", () => {
    it("deterministically shuffles candidateKeys without mutating the input", () => {
      const candidates = ["doc1#1", "doc1#2", "doc2#1", "doc2#2", "doc3#1"];
      const original = [...candidates];

      const shuffledA = randomRetrievalBaseline(candidates, 99);
      const shuffledB = randomRetrievalBaseline(candidates, 99);

      expect(candidates).toEqual(original);
      expect(shuffledA).toEqual(shuffledB);
      expect(shuffledA).toHaveLength(candidates.length);
      expect(new Set(shuffledA)).toEqual(new Set(candidates));
    });

    it("handles empty and single-item candidate lists", () => {
      expect(randomRetrievalBaseline([], 1)).toEqual([]);
      expect(randomRetrievalBaseline(["only#1"], 1)).toEqual(["only#1"]);
    });
  });
});
