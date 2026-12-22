export const BULLET_GAME_MODES = {
  "3_bullets": { label: "3 bullets in 2:00", bulletCount: 3, baseSeconds: 120 },
  "5_bullets": { label: "5 bullets in 5:00", bulletCount: 5, baseSeconds: 300 },
} as const;

export type BulletGameMode = keyof typeof BULLET_GAME_MODES;

export const INTENSITY_MULTIPLIERS = {
  relaxed: 1.5,
  standard: 1.0,
  crunch: 0.65,
} as const;

export type IntensityLevel = keyof typeof INTENSITY_MULTIPLIERS;

export const MIN_BULLET_LENGTH = 15;
export const MAX_BULLET_LENGTH = 1200;
export const DEADLINE_GRACE_MS = 2000;

export const GAME_INPUT_MODES = ["typed", "dictated"] as const;
export type GameInputMode = (typeof GAME_INPUT_MODES)[number];

export const DICTATION_TIME_MULTIPLIER = 1.15;
export const DICTATION_WARNING_SECONDS = 5;
export const DICTATION_WHISPER_CUTOFF_SECONDS = 3;
export const DICTATION_SPEECH_CUTOFF_SECONDS = 1;

export const TAB_SWITCH_NOTICE =
  "Tab switching is detectable during an attempt, not preventable." as const;

export function computeTimeLimitSeconds(
  mode: BulletGameMode,
  intensity: IntensityLevel,
  options?: { inputMode?: GameInputMode }
): number {
  const modeCfg = BULLET_GAME_MODES[mode];
  const multiplier = INTENSITY_MULTIPLIERS[intensity];
  const base = modeCfg.baseSeconds * multiplier;
  return Math.round(
    options?.inputMode === "dictated" ? base * DICTATION_TIME_MULTIPLIER : base
  );
}
