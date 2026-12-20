"use client";

import React from "react";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import type { AcronymDeckPair } from "./types";

export interface AcronymDeckListProps {
  pairs: AcronymDeckPair[];
  isCreator?: boolean;
  currentUserId?: string;
  deletingId: string | null;
  onDelete: (acronymId: string) => void;
}

export function AcronymDeckList({
  pairs,
  isCreator = false,
  currentUserId,
  deletingId,
  onDelete,
}: AcronymDeckListProps) {
  if (pairs.length === 0) {
    return (
      <Card interactive={false}>
        <CardContent className="py-10 text-center space-y-2">
          <h3 className="font-serif text-lg font-normal text-[var(--text-primary)]">
            No acronym pairs in deck
          </h3>
          <p className="font-sans text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            Select an accessible lounge file above to extract grounded acronyms and page references.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">
          Lounge Acronym Deck
        </p>
        <Badge variant="subtle">{pairs.length} pairs</Badge>
      </div>

      <ul className="space-y-2.5">
        {pairs.map((pair) => {
          const canDelete = Boolean(
            isCreator || (currentUserId && pair.creatorId === currentUserId)
          );
          return (
            <li key={pair.id}>
              <Card interactive={false}>
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono text-sm font-medium text-[var(--text-primary)] tracking-[0.02em]">
                        {pair.acronym}
                      </span>
                      <span className="font-sans text-sm text-[var(--text-primary)]">
                        {pair.expansion}
                      </span>
                    </div>

                    {pair.sentence && (
                      <p className="font-sans text-xs text-[var(--text-secondary)] leading-relaxed">
                        {pair.sentence}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">{pair.assetTitle}</Badge>
                      <Badge variant="subtle">Page {pair.sourcePage}</Badge>
                    </div>
                  </div>

                  {canDelete && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      isLoading={deletingId === pair.id}
                      onClick={() => onDelete(pair.id)}
                      aria-label={`Delete ${pair.acronym}`}
                      icon={<Trash2 className="w-3.5 h-3.5" />}
                      className="shrink-0 self-start"
                    >
                      Delete
                    </Button>
                  )}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
