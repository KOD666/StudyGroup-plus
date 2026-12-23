"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FilePlus2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { MinPassCalculator } from "./MinPassCalculator";
import { PyqUploadModal } from "./PyqUploadModal";
import { TopicRankTable } from "./TopicRankTable";
import type { AccessibleAssetOption, BlueprintDetail } from "./types";

export interface BlueprintPanelProps {
  groupId: string;
  isCreator?: boolean;
  currentUserId?: string;
}

export function BlueprintPanel({
  groupId,
  isCreator = false,
  currentUserId,
}: BlueprintPanelProps) {
  const [blueprints, setBlueprints] = useState<BlueprintDetail[]>([]);
  const [assets, setAssets] = useState<AccessibleAssetOption[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<"closed" | "create" | "add">("closed");

  const loadData = useCallback(
    async (preferredId?: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const [bpRes, assetsRes] = await Promise.all([
          fetch(`/api/groups/${groupId}/exam-prep/blueprint`),
          fetch(`/api/assets?groupId=${groupId}`),
        ]);
        const bpData = await bpRes.json();
        if (!bpRes.ok) throw new Error(bpData.error || "Failed to load blueprints");

        const list: BlueprintDetail[] = Array.isArray(bpData.blueprints) ? bpData.blueprints : [];
        setBlueprints(list);
        setSelectedId((prev) => {
          const target = preferredId || prev;
          return list.some((b) => b.id === target) ? target : (list[0]?.id ?? "");
        });

        if (assetsRes.ok) {
          const assetsData = await assetsRes.json();
          const rows: AccessibleAssetOption[] = Array.isArray(assetsData.assets) ? assetsData.assets : [];
          setAssets(rows.filter((a) => a.canAccess !== false));
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load blueprint data");
      } finally {
        setIsLoading(false);
      }
    },
    [groupId]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const active = blueprints.find((b) => b.id === selectedId) ?? blueprints[0] ?? null;
  const canDelete = Boolean(
    active && (isCreator || (currentUserId && active.creatorId === currentUserId))
  );

  async function handleDelete() {
    if (!active) return;
    setIsDeleting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/exam-prep/blueprint/${active.id}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete blueprint");
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete blueprint");
    } finally {
      setIsDeleting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading pass blueprint">
        <div className="h-14 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] animate-pulse" />
        <div className="h-44 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
        <div>
          <h2 className="font-serif text-2xl font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">
            Pass Blueprint
          </h2>
          <p className="font-sans text-xs text-[var(--text-secondary)] mt-1">
            Observed topic frequency and marks from past exam papers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {blueprints.length > 0 && (
            <select
              aria-label="Select blueprint"
              value={active?.id ?? ""}
              onChange={(e) => setSelectedId(e.target.value)}
              className="h-8 px-3 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-xs font-sans text-[var(--text-primary)] outline-none focus:border-[var(--border-hover)]"
            >
              {blueprints.map((bp) => (
                <option key={bp.id} value={bp.id}>
                  {bp.subject} — {bp.title}
                </option>
              ))}
            </select>
          )}
          {active && (
            <Button variant="secondary" size="sm" icon={<FilePlus2 className="w-3.5 h-3.5" />} onClick={() => setModalMode("add")}>
              Add Paper
            </Button>
          )}
          <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setModalMode("create")}>
            New Blueprint
          </Button>
          {canDelete && (
            <Button variant="ghost" size="sm" icon={<Trash2 className="w-3.5 h-3.5" />} isLoading={isDeleting} onClick={handleDelete} aria-label="Delete blueprint">
              Delete
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[var(--radius-button)] border border-[var(--border-focus)] bg-[var(--bg-inset)] px-4 py-3 flex items-center justify-between gap-3">
          <span className="font-mono text-xs text-[var(--text-primary)]">{error}</span>
          <Button variant="secondary" size="sm" onClick={() => loadData(selectedId)}>Retry</Button>
        </div>
      )}

      {!active ? (
        <Card interactive={false}>
          <CardContent className="py-10 text-center space-y-3">
            <h3 className="font-serif text-lg font-normal text-[var(--text-primary)]">No pass blueprints yet</h3>
            <p className="font-sans text-sm text-[var(--text-secondary)] max-w-md mx-auto">
              Upload past exam papers from lounge files, photos, or pasted text to rank observed topics and marks.
            </p>
            <Button variant="secondary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setModalMode("create")}>
              Create Pass Blueprint
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{active.subject}</Badge>
            <Badge variant="subtle">{active.paperCount} {active.paperCount === 1 ? "paper" : "papers"}</Badge>
            {active.papers.map((paper) => (
              <Badge key={paper.id} variant="outline">
                {paper.paperTitle} ({paper.year}) · {paper.totalMarks} marks
              </Badge>
            ))}
          </div>
          <MinPassCalculator key={active.id} rankedTopics={active.rankedTopics} initialPassMark={active.passMark} />
          <TopicRankTable groupId={groupId} rankedTopics={active.rankedTopics} />
        </div>
      )}

      <PyqUploadModal
        groupId={groupId}
        isOpen={modalMode !== "closed"}
        blueprintId={modalMode === "add" ? active?.id ?? null : null}
        existingSubject={active?.subject ?? ""}
        existingTitle={active?.title ?? ""}
        accessibleAssets={assets}
        onClose={() => setModalMode("closed")}
        onSuccess={(id) => loadData(id)}
      />
    </div>
  );
}
