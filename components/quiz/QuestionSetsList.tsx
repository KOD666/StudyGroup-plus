"use client";

import React from "react";
import {
  Play,
  FileText,
  Sparkles,
  UploadCloud,
  Edit,
  Trash2,
  Globe,
  Lock,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonLine } from "@/components/ui/Skeleton";
import { QuestionSetItem } from "./types";

interface QuestionSetsListProps {
  sets: QuestionSetItem[];
  isLoading: boolean;
  currentUserId?: string;
  isLoungeOwner: boolean;
  onPractice: (set: QuestionSetItem) => void;
  onEdit: (set: QuestionSetItem) => void;
  onDelete: (setId: string) => void;
  onCreateNew: () => void;
}

function getSourceBadge(source: QuestionSetItem["source"]) {
  switch (source) {
    case "ai":
      return { label: "AI Draft", icon: Sparkles, variant: "ochre" as const };
    case "import":
      return {
        label: "Imported",
        icon: UploadCloud,
        variant: "neutral" as const,
      };
    default:
      return { label: "Manual", icon: FileText, variant: "neutral" as const };
  }
}

export function QuestionSetsList({
  sets,
  isLoading,
  currentUserId,
  isLoungeOwner,
  onPractice,
  onEdit,
  onDelete,
  onCreateNew,
}: QuestionSetsListProps) {
  if (isLoading) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading question sets"
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="flex flex-col justify-between p-5 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] min-h-[10.5rem]"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <SkeletonLine className="h-5 w-16 rounded-[var(--radius-button)]" />
                <SkeletonLine className="h-5 w-20 rounded-[var(--radius-button)]" />
              </div>
              <SkeletonLine className="h-5 w-2/3" />
              <SkeletonLine className="h-3.5 w-full" />
            </div>
            <div className="pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between mt-4">
              <SkeletonLine className="h-3 w-32" />
              <SkeletonLine className="h-8 w-20 rounded-[var(--radius-button)]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (sets.length === 0) {
    return (
      <EmptyState
        title="No question sets yet"
        description="Create questions manually, bulk import from CSV/JSON, or draft questions with AI from lounge notes."
        action={
          <Button variant="secondary" size="sm" onClick={onCreateNew}>
            Create First Question Set
          </Button>
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {sets.map((set, idx) => {
        const sourceBadge = getSourceBadge(set.source);
        const SourceIcon = sourceBadge.icon;
        const isAuthor = currentUserId === set.creatorId;
        const canManage = isAuthor || isLoungeOwner;
        const isDraft = set.status === "draft";

        return (
          <div
            key={set.id}
            style={{ "--sg-i": idx } as React.CSSProperties}
            className="sg-rise-in flex flex-col justify-between p-5 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] transition-colors"
          >
            <div>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={sourceBadge.variant}>
                    <SourceIcon className="w-3 h-3" />
                    <span>{sourceBadge.label}</span>
                  </Badge>

                  {isDraft ? (
                    <Badge variant="ochre">
                      <Lock className="w-3 h-3" />
                      <span>Draft</span>
                    </Badge>
                  ) : (
                    <Badge variant="neutral">
                      <Globe className="w-3 h-3" />
                      <span>Published</span>
                    </Badge>
                  )}
                </div>

                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Edit set metadata"
                      onClick={() => onEdit(set)}
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[var(--radius-button)] hover:bg-[var(--bg-inset)] cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete set"
                      onClick={() => onDelete(set.id)}
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[var(--radius-button)] hover:bg-[var(--bg-inset)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <h3 className="font-serif text-lg font-normal text-[var(--text-primary)] mb-1">
                {set.title}
              </h3>

              {set.description && (
                <p className="font-sans text-xs text-[var(--text-secondary)] line-clamp-2 mb-3">
                  {set.description}
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3 mt-4">
              <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)] font-mono">
                <span>{set.questionCount} Questions</span>
                <span>•</span>
                <span className="truncate max-w-[120px]">
                  by {set.creatorName || "Member"}
                </span>
              </div>

              {isDraft ? (
                canManage ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Edit className="w-3 h-3" />}
                    onClick={() => onEdit(set)}
                  >
                    Review &amp; Publish
                  </Button>
                ) : null
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Play className="w-3 h-3" />}
                  onClick={() => onPractice(set)}
                >
                  Practice
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
