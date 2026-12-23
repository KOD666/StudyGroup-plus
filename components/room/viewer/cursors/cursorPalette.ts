/**
 * Small palette of accessible cursor colors.
 */
export const CURSOR_PALETTE = [
  "var(--cursor-1)",
  "var(--cursor-2)",
  "var(--cursor-3)",
  "var(--cursor-4)",
  "var(--cursor-5)",
  "var(--cursor-6)",
  "var(--cursor-7)",
  "var(--cursor-8)",
];

/**
 * Deterministically maps any participant identity string to a fixed palette token.
 */
export function getParticipantCursorColor(identity: string): string {
  if (!identity) return CURSOR_PALETTE[0] ?? "var(--cursor-1)";
  let hash = 0;
  for (let i = 0; i < identity.length; i++) {
    hash = (hash << 5) - hash + identity.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % CURSOR_PALETTE.length;
  return CURSOR_PALETTE[index] ?? CURSOR_PALETTE[0] ?? "var(--cursor-1)";
}
