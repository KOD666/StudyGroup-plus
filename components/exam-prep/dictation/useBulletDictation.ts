"use client";

import { useCallback, useRef, useState } from "react";
import { MAX_BULLET_LENGTH } from "@/lib/exam-prep/grader/constants";
import { appendTranscriptSegment, parseDictationCommand } from "@/lib/exam-prep/dictation";
import { useGameDictation } from "./useGameDictation";

export function applyBulletDictationSegment(
  currentBullets: string[],
  targetIdx: number,
  text: string,
  bulletCount: number
): { bullets: string[]; nextIndex: number; advanced: boolean } {
  const cmd = parseDictationCommand(text, "bullets");
  const segmentText = cmd?.type === "next_bullet" ? cmd.cleanText : text;
  const bullets = segmentText
    ? currentBullets.map((item, i) =>
        i === targetIdx
          ? appendTranscriptSegment(item, segmentText, MAX_BULLET_LENGTH)
          : item
      )
    : currentBullets;
  const advanced = cmd?.type === "next_bullet" && bulletCount > 0;
  const nextIndex = advanced ? (targetIdx + 1) % bulletCount : targetIdx;
  return { bullets, nextIndex, advanced };
}

export interface UseBulletDictationOptions {
  groupId: string;
  bulletCount: number;
  bulletInputPrefix: string;
  isActive: boolean;
  remainingSeconds: number;
  initialActive?: boolean;
}

/**
 * Shared bullet-input state, synchronous bulletsRef, and dictation routing for bullet games.
 */
export function useBulletDictation({
  groupId,
  bulletCount,
  bulletInputPrefix,
  isActive,
  remainingSeconds,
  initialActive = true,
}: UseBulletDictationOptions) {
  const [bullets, setBullets] = useState<string[]>(() =>
    initialActive ? Array.from({ length: bulletCount }, () => "") : []
  );
  const [activeBulletIndex, setActiveBulletIndex] = useState(0);
  const bulletsRef = useRef<string[]>(bullets);
  const activeBulletIndexRef = useRef(0);

  const selectBullet = useCallback((idx: number) => {
    activeBulletIndexRef.current = idx;
    setActiveBulletIndex(idx);
  }, []);

  const focusBullet = useCallback(
    (idx: number) => {
      if (typeof document !== "undefined") {
        document.getElementById(`${bulletInputPrefix}-${idx}`)?.focus();
      }
    },
    [bulletInputPrefix]
  );

  const advanceBullet = useCallback(() => {
    if (bulletCount <= 0) return;
    const nextIdx = (activeBulletIndexRef.current + 1) % bulletCount;
    selectBullet(nextIdx);
    focusBullet(nextIdx);
  }, [bulletCount, focusBullet, selectBullet]);

  const updateBullet = useCallback((idx: number, value: string) => {
    const next = bulletsRef.current.map((item, i) => (i === idx ? value : item));
    bulletsRef.current = next;
    setBullets(next);
  }, []);

  const resetBullets = useCallback(
    (count: number) => {
      const next = Array.from({ length: count }, () => "");
      bulletsRef.current = next;
      setBullets(next);
      selectBullet(0);
    },
    [selectBullet]
  );

  const dictation = useGameDictation({
    groupId,
    isActive,
    remainingSeconds,
    onSegment: (text) => {
      const applied = applyBulletDictationSegment(
        bulletsRef.current,
        activeBulletIndexRef.current,
        text,
        bulletCount
      );
      bulletsRef.current = applied.bullets;
      setBullets(applied.bullets);
      if (applied.advanced) {
        selectBullet(applied.nextIndex);
        focusBullet(applied.nextIndex);
      }
    },
  });

  return {
    bullets,
    bulletsRef,
    activeBulletIndex,
    selectBullet,
    advanceBullet,
    updateBullet,
    resetBullets,
    dictation,
  };
}
