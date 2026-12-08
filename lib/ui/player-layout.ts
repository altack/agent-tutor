/**
 * The player's pane sizes, kept in a cookie rather than localStorage so the
 * server can render the learner's own arrangement on the first paint instead
 * of a default that jumps once the client reads storage.
 */
export const PLAYER_LAYOUT_COOKIE = "at_player_layout";

const PANELS = ["play-outline", "play-lesson", "play-tutor"] as const;

/** Percentages by panel id, or undefined for anything malformed. */
export function parsePlayerLayout(raw: string | undefined): Record<string, number> | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(decodeURIComponent(raw)) as unknown;
    if (!value || typeof value !== "object") return undefined;
    const out: Record<string, number> = {};
    let sum = 0;
    for (const id of PANELS) {
      const n = (value as Record<string, unknown>)[id];
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100) return undefined;
      out[id] = n;
      sum += n;
    }
    return Math.abs(sum - 100) < 1 ? out : undefined;
  } catch {
    return undefined;
  }
}

export function writePlayerLayout(layout: Record<string, number>): void {
  const value = encodeURIComponent(JSON.stringify(layout));
  document.cookie = `${PLAYER_LAYOUT_COOKIE}=${value}; path=/learn; max-age=31536000; samesite=lax`;
}
