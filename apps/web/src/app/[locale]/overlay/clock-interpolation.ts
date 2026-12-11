/**
 * Client-side game-clock interpolation for the broadcast overlay and the site
 * board. The server sends an event on every displayed change, which includes
 * each whole second of the game clock, so the anchor is refreshed about once a
 * second while the clock runs. Between anchors the game clock advances locally:
 * that keeps the sub-minute tenths moving and rides out a late event.
 *
 * The shot clock is NOT interpolated. It has its own start/stop state (held at
 * 24 after a basket while the game clock runs, for one) that the panel does not
 * report reliably, so counting it down locally showed values the panel never
 * had. Every shot-clock change arrives as an event; render the server text.
 *
 * Pure + framework-free so it is unit-testable in the node/happy-dom suite.
 */

/** Freeze + dim after this long without an event (matches the server stale window). */
export const STALE_MS = 30_000;

export interface ClockAnchor {
  clockMs: number | null;
  clockText: string; // server value, used as the fallback when not interpolating
  clockRunning: boolean;
  anchorAt: number; // performance.now() captured at SSE receipt
}

/** "MM:SS" at/above a minute (ceil whole seconds); "S.t" below (floor to a tenth). */
export function formatGameClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped >= 60_000) {
    const total = Math.ceil(clamped / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  const tenths = Math.floor(clamped / 100);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

export function isStale(anchor: ClockAnchor, now: number): boolean {
  return now - anchor.anchorAt > STALE_MS;
}

/**
 * Whether the overlay should dim. The server's own `stale` flag always applies.
 * Client-side staleness only applies while the clock is RUNNING: a running clock
 * produces an event every second, so >30s of silence means a dead feed. A stopped clock (timeout, quarter break) is expected to be silent and
 * must not dim.
 */
export function shouldDim(
  serverStale: boolean,
  anchor: ClockAnchor | null,
  now: number,
): boolean {
  return (
    serverStale ||
    (anchor !== null && anchor.clockRunning && isStale(anchor, now))
  );
}

/** The game-clock text to show at `now` for the given anchor. */
export function interpolate(anchor: ClockAnchor, now: number): string {
  if (!anchor.clockRunning || anchor.clockMs == null) return anchor.clockText;
  const elapsedMs = Math.max(0, now - anchor.anchorAt);
  return formatGameClock(anchor.clockMs - elapsedMs);
}
