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

export const TAB_SWITCH_NOTICE =
  "Tab switching is detectable during an attempt, not preventable." as const;

export function computeTimeLimitSeconds(
  mode: BulletGameMode,
  intensity: IntensityLevel
): number {
  const modeCfg = BULLET_GAME_MODES[mode];
  const multiplier = INTENSITY_MULTIPLIERS[intensity];
  return Math.round(modeCfg.baseSeconds * multiplier);
}
