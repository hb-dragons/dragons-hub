/** Longest delay the overlay accepts: one minute. */
const MAX_DELAY_MS = 60_000;

/**
 * Read the overlay's `delay` query parameter, in milliseconds.
 *
 * `/overlay?delay=6000` holds the scoreboard back 6 s so it lines up with a
 * camera picture that reaches OBS late. Anything unusable means no delay.
 */
export function parseDelayMs(raw: string | string[] | undefined): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n), MAX_DELAY_MS);
}
