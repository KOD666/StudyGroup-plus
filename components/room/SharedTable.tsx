"use client";

import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { MicOff, Send, X } from "lucide-react";
import { Room, RoomEvent, type RemoteParticipant } from "livekit-client";
import {
  parseQuestionPacket,
  QUESTION_MAX_LENGTH,
  type FlyQuestion,
} from "@/lib/question-packet";
import { useRoomPresence } from "./useRoomPresence";

interface LandedQuestion extends FlyQuestion {
  to?: string;
}

/** Fixed-height strip: who is at the table, and a quiet way to ask the speaker. */
export function SharedTable({
  room,
  groupId,
}: {
  room: Room | null;
  groupId: string;
}) {
  const seats = useRoomPresence(room);
  const reduceMotion = useReducedMotion();
  const [questions, setQuestions] = useState<LandedQuestion[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const tableRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const planeRef = useRef<SVGSVGElement>(null);
  const lastSpeakerRef = useRef<{ identity: string; name: string }[]>([]);
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;

  useEffect(() => {
    if (!room) return;
    let alive = true;

    // Remember the two most recent speakers so a pause (or the asker talking)
    // still leaves someone to fly to.
    const onSpeakers = () => {
      for (const p of [...room.activeSpeakers].reverse()) {
        lastSpeakerRef.current = [
          { identity: p.identity, name: p.name || p.identity },
          ...lastSpeakerRef.current.filter((s) => s.identity !== p.identity),
        ].slice(0, 2);
      }
    };

    const onData = (payload: Uint8Array, participant?: RemoteParticipant) => {
      const q = parseQuestionPacket(payload, participant);
      if (!q) return;
      const speaker = lastSpeakerRef.current.find(
        (s) =>
          s.identity !== q.askerId &&
          (s.identity === room.localParticipant.identity ||
            room.remoteParticipants.has(s.identity))
      );
      const land = () => {
        if (!alive) return;
        setQuestions((prev) =>
          [
            { ...q, to: speaker?.name },
            ...prev.filter((p) => p.id !== q.id),
          ].slice(0, 3)
        );
      };

      const plane = planeRef.current;
      const from = inputRef.current?.getBoundingClientRect();
      const seat = Array.from(
        tableRef.current?.querySelectorAll<HTMLElement>("[data-seat]") ?? []
      ).find((el) => el.dataset.seat === speaker?.identity);
      const target = (seat ?? tableRef.current)?.getBoundingClientRect();
      if (reduceRef.current || !plane?.animate || !from || !target) {
        land();
        return;
      }
      const x0 = from.left + 8;
      const y0 = from.top;
      const x1 = target.left + target.width / 2 - 12;
      const y1 = target.top;
      const flight = plane.animate(
        [
          {
            opacity: 1,
            transform: `translate(${x0}px, ${y0}px) rotate(-20deg) scale(0.6)`,
          },
          {
            opacity: 1,
            transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 120}px) rotate(-8deg) scale(1.3)`,
            offset: 0.55,
          },
          {
            opacity: 0,
            transform: `translate(${x1}px, ${y1}px) rotate(12deg) scale(0.7)`,
          },
        ],
        { duration: 1100, easing: "cubic-bezier(0.65, 0, 0.35, 1)" }
      );
      flight.finished.then(land, land);
    };

    room.on(RoomEvent.ActiveSpeakersChanged, onSpeakers);
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      alive = false;
      room.off(RoomEvent.ActiveSpeakersChanged, onSpeakers);
      room.off(RoomEvent.DataReceived, onData);
      lastSpeakerRef.current = [];
      setQuestions([]);
    };
  }, [room]);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !room) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/groups/${groupId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (res.ok) setDraft("");
      else if (res.status === 429)
        setError("Too many questions. Wait a minute.");
      else setError("Could not send. Try again.");
    } catch {
      setError("Could not send. Try again.");
    } finally {
      setSending(false);
    }
  }

  const talking = seats.filter((s) => s.speaking).length;

  return (
    <div className="relative mt-3 flex h-[5.5rem] shrink-0 items-center gap-3 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3 sm:gap-4 sm:px-4">
      <p className="hidden w-20 shrink-0 font-serif text-base tabular-nums md:block">
        {!room
          ? "Joining…"
          : talking
            ? `${talking} talking`
            : `${seats.length} here`}
      </p>

      <ul
        ref={tableRef}
        aria-label="People at the table"
        className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto"
        tabIndex={0}
      >
        {seats.map((s) => (
          <li
            key={s.identity}
            data-seat={s.identity}
            aria-label={`${s.name}${s.isLocal ? " (you)" : ""}, ${s.speaking ? "talking" : s.micOn ? "listening" : "muted"}`}
            className="flex w-16 shrink-0 flex-col items-center gap-1 py-2"
          >
            <span className="relative grid h-10 w-10 place-items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-xs font-semibold">
              {s.name.substring(0, 2).toUpperCase()}
              {s.speaking && (
                <>
                  <span className="absolute -inset-1 rounded-full border-2 border-[var(--text-primary)]" />
                  <span className="absolute -inset-1 rounded-full border border-[var(--text-primary)] motion-safe:animate-ping" />
                </>
              )}
              {!s.micOn && (
                <span className="absolute -bottom-1 -right-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-inset)] p-0.5 text-[var(--text-secondary)]">
                  <MicOff className="h-3 w-3" aria-hidden="true" />
                </span>
              )}
            </span>
            <span className="w-full truncate text-center text-[0.6875rem] text-[var(--text-secondary)]">
              {s.isLocal ? "You" : s.name}
            </span>
          </li>
        ))}
      </ul>

      <form onSubmit={ask} className="flex w-40 shrink-0 gap-2 sm:w-72">
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
          }}
          maxLength={QUESTION_MAX_LENGTH}
          disabled={!room}
          aria-label="Ask the speaker a question"
          placeholder="Ask the speaker…"
          className="h-10 min-w-0 flex-1 select-text rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-primary)] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!room || sending || !draft.trim()}
          aria-label="Send question"
          className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-[var(--radius-button)] bg-[var(--invert-bg)] text-[var(--invert-text)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      {error && (
        <p
          role="alert"
          className="absolute bottom-full right-3 mb-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-overlay)] px-2 py-1 text-xs"
        >
          {error}
        </p>
      )}

      <ul
        aria-live="polite"
        className="absolute bottom-full left-3 z-30 mb-2 flex max-w-[min(22rem,90%)] flex-col gap-2"
      >
        {questions.map((q) => (
          <li
            key={q.id}
            className="flex items-start gap-2 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-overlay)] py-1 pl-3 pr-1 text-xs"
          >
            <span className="min-w-0 flex-1 select-text break-words py-2">
              <span className="block text-[var(--text-secondary)]">
                {q.askerName} asks{q.to ? ` ${q.to}` : ""}
              </span>
              {q.text}
            </span>
            <button
              type="button"
              aria-label={`Dismiss question from ${q.askerName}`}
              onClick={() =>
                setQuestions((prev) => prev.filter((p) => p.id !== q.id))
              }
              className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center text-[var(--text-secondary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      <svg
        ref={planeRef}
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="pointer-events-none fixed left-0 top-0 z-50 h-8 w-8 fill-[var(--bg-elevated)] stroke-[var(--text-primary)] opacity-0"
        strokeWidth={1.4}
        strokeLinejoin="round"
      >
        <path d="M2 11 22 3l-6 18-4-7-10-3z" />
        <path d="M12 14 22 3" />
      </svg>
    </div>
  );
}
