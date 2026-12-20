"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import {
  HairlineTable,
  HairlineTableBody,
  HairlineTableCell,
  HairlineTableHead,
  HairlineTableHeadCell,
  HairlineTableRow,
} from "@/components/ui/HairlineTable";
import type { RankedTopicSummary } from "./types";

export interface TopicRankTableProps {
  groupId: string;
  rankedTopics: RankedTopicSummary[];
}

export function TopicRankTable({ groupId, rankedTopics }: TopicRankTableProps) {
  return (
    <Card interactive={false} className="overflow-hidden">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">
            Observed Topic Frequency
          </h3>
          <p className="font-sans text-xs text-[var(--text-secondary)]">
            Ordered by recency-weighted marks observed across uploaded past papers.
          </p>
        </div>
        <Badge variant="subtle">
          {rankedTopics.length} {rankedTopics.length === 1 ? "topic" : "topics"}
        </Badge>
      </CardHeader>

      {rankedTopics.length === 0 ? (
        <CardContent>
          <p
            role="status"
            className="font-sans text-sm text-[var(--text-secondary)] py-6 text-center"
          >
            No parsed topics available for this blueprint yet.
          </p>
        </CardContent>
      ) : (
        <HairlineTable>
          <HairlineTableHead>
            <HairlineTableRow className="hover:bg-transparent">
              <HairlineTableHeadCell>Topic</HairlineTableHeadCell>
              <HairlineTableHeadCell>Observed Papers</HairlineTableHeadCell>
              <HairlineTableHeadCell>Total / Avg Marks</HairlineTableHeadCell>
              <HairlineTableHeadCell>Recency-Weighted Score</HairlineTableHeadCell>
              <HairlineTableHeadCell>Matching Notes</HairlineTableHeadCell>
            </HairlineTableRow>
          </HairlineTableHead>
          <HairlineTableBody>
            {rankedTopics.map((item) => (
              <HairlineTableRow key={item.topic}>
                <HairlineTableCell className="align-top">
                  <div className="font-sans font-medium text-[var(--text-primary)]">
                    {item.topic}
                  </div>
                  <div className="font-mono text-xs text-[var(--text-secondary)] mt-0.5 tracking-[0.02em]">
                    {item.questionCount}{" "}
                    {item.questionCount === 1 ? "question" : "questions"}
                  </div>
                </HairlineTableCell>

                <HairlineTableCell className="align-top">
                  <div className="font-sans text-sm text-[var(--text-primary)]">
                    asked in {item.papersAskedIn} of the last {item.totalPapers}{" "}
                    {item.totalPapers === 1 ? "paper" : "papers"}
                  </div>
                  <div className="font-mono text-xs text-[var(--text-secondary)] mt-1 tracking-[0.02em]">
                    {item.years.join(", ")}
                  </div>
                </HairlineTableCell>

                <HairlineTableCell className="align-top">
                  <div className="font-mono text-xs text-[var(--text-primary)] tracking-[0.02em]">
                    {item.totalMarks} marks across papers
                  </div>
                  <div className="font-mono text-xs text-[var(--text-secondary)] mt-1 tracking-[0.02em]">
                    {item.averageMarks} avg / paper
                  </div>
                </HairlineTableCell>

                <HairlineTableCell className="align-top">
                  <span className="font-mono text-sm text-[var(--text-primary)] tracking-[0.02em]">
                    {item.weightedScore.toFixed(1)}
                  </span>
                </HairlineTableCell>

                <HairlineTableCell className="align-top">
                  {item.noteLinks.length === 0 ? (
                    <span className="font-sans text-xs text-[var(--text-secondary)]">
                      No matching notes indexed
                    </span>
                  ) : (
                    <ul className="space-y-1.5">
                      {item.noteLinks.map((link, idx) => (
                        <li key={`${link.assetId}-${link.section}-${idx}`}>
                          <Link
                            href={`/lounges/${groupId}/folios/${link.assetId}`}
                            className="inline-flex items-center gap-1 font-sans text-xs text-[var(--text-primary)] hover:text-[var(--text-secondary)] underline underline-offset-4 decoration-[var(--border-hover)] transition-colors duration-[var(--dur-fast)]"
                          >
                            <span>
                              {link.title} · {link.section}
                              {link.pageStart !== null
                                ? ` (p. ${link.pageStart})`
                                : ""}
                            </span>
                            <ArrowUpRight className="w-3 h-3 shrink-0" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </HairlineTableCell>
              </HairlineTableRow>
            ))}
          </HairlineTableBody>
        </HairlineTable>
      )}
    </Card>
  );
}
