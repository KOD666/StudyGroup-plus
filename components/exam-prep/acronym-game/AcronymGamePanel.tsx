"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Clock, Eye, EyeOff, FileText, Minus, Play, RotateCcw, SkipForward } from "lucide-react";
import { INTENSITY_MULTIPLIERS } from "@/lib/exam-prep/grader/constants";
import { isExpansionMatch } from "@/lib/exam-prep/acronyms/deck";
import { appendTranscriptSegment, parseDictationCommand } from "@/lib/exam-prep/dictation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { MicDictationBar, MicPreflightButton } from "../dictation/MicDictationBar";
import { useGameDictation, useMicPermission } from "../dictation/useGameDictation";
import { AcronymDeckList } from "./AcronymDeckList";
import type { AccessibleAssetOption, AcronymDeckPair, AcronymRoundAnswer, IntensityLevel } from "./types";

export interface AcronymGamePanelProps { groupId: string; isCreator?: boolean; currentUserId?: string; initialPairs?: AcronymDeckPair[]; }

export interface AcronymRoundState {
  pairs: AcronymDeckPair[];
  index: number;
  input: string;
  showHint: boolean;
  secondsLeft: number;
  answers: AcronymRoundAnswer[];
}

export function resolveAcronymExpiry(
  round: AcronymRoundState,
  hold: { wasHeldAtZero: boolean; heldIndex: number | null }
): AcronymRoundState {
  const advancedDuringHold = hold.wasHeldAtZero && hold.heldIndex !== null && round.index !== hold.heldIndex;
  if (advancedDuringHold) {
    return { ...round, secondsLeft: 0 };
  }
  const active = round.pairs[round.index];
  const nextAnswers = active
    ? [...round.answers, { pair: active, userInput: round.input.trim(), correct: false }]
    : round.answers;
  return { ...round, secondsLeft: 0, answers: nextAnswers };
}

export function AcronymGamePanel({ groupId, isCreator = false, currentUserId, initialPairs }: AcronymGamePanelProps) {
  const [pairs, setPairs] = useState<AcronymDeckPair[]>(initialPairs ?? []);
  const [assets, setAssets] = useState<AccessibleAssetOption[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [intensity, setIntensity] = useState<IntensityLevel>("standard");
  const [phase, setPhase] = useState<"deck" | "playing" | "summary">("deck");
  const [round, setRound] = useState<AcronymRoundState>({ pairs: [], index: 0, input: "", showHint: false, secondsLeft: 45, answers: [] });
  const [isLoading, setIsLoading] = useState(initialPairs === undefined);
  const [isExtracting, setIsExtracting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const deadlineRef = useRef(0);
  const transcribeHoldStartRef = useRef<number | null>(null);
  const wasHeldAtZeroRef = useRef(false);
  const heldIndexRef = useRef<number | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const roundRef = useRef(round);
  roundRef.current = round;
  const roundSeconds = Math.round(45 * INTENSITY_MULTIPLIERS[intensity]);
  const micPermission = useMicPermission();

  const loadData = useCallback(async () => {
    setIsLoading(true); setError(null);
    try {
      const [deckRes, assetRes] = await Promise.all([fetch(`/api/groups/${groupId}/exam-prep/acronyms`), fetch(`/api/assets?groupId=${groupId}`)]);
      const deckData = await deckRes.json();
      if (!deckRes.ok) throw new Error(deckData.error || "Failed to load acronym deck");
      setPairs(Array.isArray(deckData.pairs) ? (deckData.pairs as AcronymDeckPair[]) : []);
      if (assetRes.ok) {
        const assetData = await assetRes.json();
        const accessible = (Array.isArray(assetData.assets) ? (assetData.assets as AccessibleAssetOption[]) : []).filter((a) => a.canAccess !== false);
        setAssets(accessible);
        setSelectedAssetId((prev) => (accessible.some((a) => a.id === prev) ? prev : (accessible[0]?.id ?? "")));
      }
    } catch (err: unknown) { setError(err instanceof Error ? err.message : "Failed to load acronym game"); }
    finally { setIsLoading(false); }
  }, [groupId]);

  useEffect(() => { loadData(); }, [loadData]);

  const submitAnswer = useCallback((skipped: boolean, overrideInput?: string) => {
    const current = roundRef.current;
    const active = current.pairs[current.index];
    if (!active) return;
    const rawInput = overrideInput ?? current.input;
    const correct = !skipped && isExpansionMatch(rawInput, active.expansion);
    const nextAnswers = [...current.answers, { pair: active, userInput: skipped ? "" : rawInput.trim(), correct }];
    const finished = current.index + 1 >= current.pairs.length;
    setRound((r) => ({ ...r, answers: nextAnswers, input: "", showHint: false, index: finished ? r.index : r.index + 1 }));
    if (finished) setPhase("summary");
  }, []);

  const dictation = useGameDictation({
    groupId,
    isActive: phase === "playing",
    remainingSeconds: round.secondsLeft,
    onSegment: (text) => {
      if (phaseRef.current !== "playing") return;
      const active = roundRef.current.pairs[roundRef.current.index];
      if (!active) return;
      const cmd = parseDictationCommand(text, "acronym");
      if (cmd?.type === "skip") {
        submitAnswer(true);
        return;
      }
      if (cmd?.type === "submit") {
        const nextInput = cmd.cleanText
          ? appendTranscriptSegment(roundRef.current.input, cmd.cleanText, 200)
          : roundRef.current.input;
        if (nextInput.trim()) submitAnswer(false, nextInput);
        return;
      }
      const nextInput = appendTranscriptSegment(roundRef.current.input, text, 200);
      setRound((r) => ({ ...r, input: nextInput }));
      if (isExpansionMatch(nextInput, active.expansion)) {
        submitAnswer(false, nextInput);
      }
    },
  });

  const isTranscribingRef = useRef(false);
  isTranscribingRef.current = dictation.isTranscribing;

  useEffect(() => {
    if (phase !== "playing") {
      transcribeHoldStartRef.current = null;
      wasHeldAtZeroRef.current = false;
      heldIndexRef.current = null;
      return;
    }
    const id = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      if (remaining === 0 && isTranscribingRef.current) {
        if (transcribeHoldStartRef.current === null) {
          transcribeHoldStartRef.current = Date.now();
          wasHeldAtZeroRef.current = true;
          heldIndexRef.current = roundRef.current.index;
        }
        if (Date.now() - transcribeHoldStartRef.current < 4000) {
          setRound((r) => (r.secondsLeft === 0 ? r : { ...r, secondsLeft: 0 }));
          return;
        }
      }
      transcribeHoldStartRef.current = null;
      const holdSnapshot = {
        wasHeldAtZero: wasHeldAtZeroRef.current,
        heldIndex: heldIndexRef.current,
      };
      wasHeldAtZeroRef.current = false;
      heldIndexRef.current = null;
      setRound((r) => (remaining === 0 ? resolveAcronymExpiry(r, holdSnapshot) : { ...r, secondsLeft: remaining }));
      if (remaining === 0) setPhase("summary");
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  async function handleExtract() {
    if (!selectedAssetId) return;
    setIsExtracting(true); setError(null); setStatusMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/acronyms`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assetId: selectedAssetId }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to extract acronyms");
      if (Array.isArray(data.pairs)) setPairs(data.pairs as AcronymDeckPair[]);
      const added = typeof data.added === "number" ? data.added : 0;
      setStatusMessage(added > 0 ? `Added ${added} acronym pair${added === 1 ? "" : "s"} to the deck.` : "No new acronym pairs found in that file.");
    } catch (err: unknown) { setError(err instanceof Error ? err.message : "Failed to extract acronyms"); }
    finally { setIsExtracting(false); }
  }

  async function handleDelete(acronymId: string) {
    setDeletingId(acronymId); setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/acronyms?acronymId=${encodeURIComponent(acronymId)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete acronym");
      setPairs((prev) => prev.filter((p) => p.id !== acronymId));
    } catch (err: unknown) { setError(err instanceof Error ? err.message : "Failed to delete acronym"); }
    finally { setDeletingId(null); }
  }

  function startRound() {
    if (pairs.length === 0) return;
    deadlineRef.current = Date.now() + roundSeconds * 1000;
    transcribeHoldStartRef.current = null;
    wasHeldAtZeroRef.current = false;
    heldIndexRef.current = null;
    setRound({ pairs: [...pairs].sort(() => Math.random() - 0.5), index: 0, input: "", showHint: false, secondsLeft: roundSeconds, answers: [] });
    setStatusMessage(null); setPhase("playing");
  }

  if (isLoading) return <div className="space-y-4" aria-busy="true" aria-label="Loading acronym game"><div className="h-14 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] animate-pulse" /><div className="h-36 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] animate-pulse" /></div>;

  if (phase === "playing") {
    const active = round.pairs[round.index];
    if (!active) return null;
    return (
      <Card interactive={false}><CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><Badge variant="neutral">Card {round.index + 1} / {round.pairs.length}</Badge><Badge variant="subtle" className="capitalize">{intensity}</Badge></div>
        <div className="flex items-center gap-2"><Badge variant="neutral" role="timer" aria-label={`Time remaining: ${round.secondsLeft} seconds`}><Clock className="w-3 h-3" aria-hidden="true" /><span>{round.secondsLeft}s</span></Badge><Button type="button" variant="ghost" size="sm" onClick={() => { dictation.cancelListening(); setPhase("summary"); }}>End Round</Button></div>
      </CardHeader><CardContent className="space-y-5">
        <div className="p-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-center space-y-2"><p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Expand Acronym</p><p className="font-mono text-3xl font-medium text-[var(--text-primary)] tracking-[0.04em]">{active.acronym}</p></div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" icon={round.showHint ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />} onClick={() => setRound((r) => ({ ...r, showHint: !r.showHint }))}>{round.showHint ? "Hide Context Hint" : "Show Context Hint"}</Button>
          <div className="flex items-center gap-1.5"><Badge variant="outline">{active.assetTitle}</Badge><Badge variant="subtle">Page {active.sourcePage}</Badge></div>
        </div>
        {round.showHint && <div className="p-3.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] font-sans text-sm text-[var(--text-secondary)] leading-relaxed">{active.sentence || "No context sentence available."}</div>}
        <MicDictationBar
          dictation={dictation}
          isActive={phase === "playing"}
          remainingSeconds={round.secondsLeft}
          totalSeconds={roundSeconds}
          incompleteCount={1}
          targetLabel="Acronym expansion"
          voiceHint='Say "skip" or "submit answer" · Alt+M toggles mic'
        />
        <form onSubmit={(e) => { e.preventDefault(); if (round.input.trim()) submitAnswer(false); }} className="space-y-3">
          <Input aria-label="Acronym expansion" placeholder="Type full expansion and press Enter..." value={round.input} onChange={(e) => setRound((r) => ({ ...r, input: e.target.value }))} autoFocus />
          <div className="flex items-center justify-end gap-2"><Button type="button" variant="secondary" size="sm" icon={<SkipForward className="w-3.5 h-3.5" />} onClick={() => submitAnswer(true)}>Skip</Button><Button type="submit" variant="primary" size="sm" disabled={!round.input.trim()}>Submit</Button></div>
        </form>
      </CardContent></Card>
    );
  }

  if (phase === "summary") {
    const correctCount = round.answers.filter((a) => a.correct).length;
    return (
      <Card interactive={false}><CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Round Summary</p><h3 className="font-serif text-xl font-normal text-[var(--text-primary)]">{correctCount} / {round.answers.length} correct</h3></div>
        <div className="flex items-center gap-2"><Button type="button" variant="secondary" size="sm" onClick={() => setPhase("deck")}>Back to Deck</Button><Button type="button" variant="primary" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={startRound}>Play Again</Button></div>
      </CardHeader><CardContent>
        {round.answers.length === 0 ? <p className="font-sans text-sm text-[var(--text-secondary)]">No acronyms were attempted in this round.</p> : (
          <ul className="space-y-2">{round.answers.map((item, idx) => (
            <li key={`${item.pair.id}-${idx}`} className="p-3.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">{item.correct ? <Check className="w-4 h-4 shrink-0 text-[var(--text-primary)]" aria-hidden="true" /> : <Minus className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />}<span className="font-mono text-sm font-medium text-[var(--text-primary)]">{item.pair.acronym}</span><span className="font-sans text-sm text-[var(--text-primary)]">{item.pair.expansion}</span></div>
                <div className="flex flex-wrap items-center gap-1.5"><Badge variant={item.correct ? "neutral" : "outline"}>{item.correct ? "Correct" : "Missed"}</Badge><Badge variant="outline">{item.pair.assetTitle}</Badge><Badge variant="subtle">Page {item.pair.sourcePage}</Badge></div>
              </div>
              {!item.correct && item.userInput && <p className="font-mono text-xs text-[var(--text-secondary)] pl-6">Your answer: {item.userInput}</p>}
            </li>
          ))}</ul>
        )}
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
        <div><h2 className="font-serif text-2xl font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">Acronym Game</h2><p className="font-sans text-xs text-[var(--text-secondary)] mt-1">Timed expansion drills grounded to exact pages in lounge files.</p></div>
        <Button type="button" variant="primary" size="sm" icon={<Play className="w-3.5 h-3.5" />} disabled={pairs.length === 0} onClick={startRound}>Start {roundSeconds}s Round</Button>
      </div>
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <FileText className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
          <select aria-label="Select lounge file" value={selectedAssetId} onChange={(e) => setSelectedAssetId(e.target.value)} disabled={assets.length === 0 || isExtracting} className="bg-[var(--bg-inset)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-xs font-sans px-3 py-2 max-w-xs w-full outline-none focus:ring-2 focus:ring-[var(--border-focus)]">
            {assets.length === 0 ? <option value="">No accessible files</option> : assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.title} ({asset.fileType})</option>)}
          </select>
          <Button type="button" variant="secondary" size="sm" isLoading={isExtracting} disabled={!selectedAssetId} onClick={handleExtract}>Extract Acronyms</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <MicPreflightButton permission={micPermission.permission} isChecking={micPermission.isChecking} onRequest={micPermission.requestPermission} />
          <div className="flex gap-1 p-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]" role="group" aria-label="Intensity level">
            {(Object.keys(INTENSITY_MULTIPLIERS) as IntensityLevel[]).map((key) => (
              <button key={key} type="button" onClick={() => setIntensity(key)} className={`px-2.5 py-1 rounded-[var(--radius-button)] font-mono text-xs capitalize transition-colors duration-[var(--dur-fast)] cursor-pointer ${intensity === key ? "bg-[var(--invert-bg)] text-[var(--invert-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{key} ({Math.round(45 * INTENSITY_MULTIPLIERS[key])}s)</button>
            ))}
          </div>
        </div>
      </div>
      {micPermission.error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] px-1">{micPermission.error}</p>}
      {statusMessage && <p role="status" className="font-mono text-xs text-[var(--text-secondary)] px-1">{statusMessage}</p>}
      {error && <div role="alert" className="rounded-[var(--radius-button)] border border-[var(--border-focus)] bg-[var(--bg-inset)] px-4 py-3 flex items-center justify-between gap-3"><span className="font-mono text-xs text-[var(--text-primary)]">{error}</span><Button type="button" variant="secondary" size="sm" onClick={loadData}>Retry</Button></div>}
      <AcronymDeckList pairs={pairs} isCreator={isCreator} currentUserId={currentUserId} deletingId={deletingId} onDelete={handleDelete} />
    </div>
  );
}
