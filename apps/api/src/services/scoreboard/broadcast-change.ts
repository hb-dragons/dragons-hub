/**
 * The fields that, when they change, the overlay and the site board must see.
 *
 * Every displayed change is relevant, clock ticks included. An earlier version
 * suppressed plain countdown ticks and let the clients interpolate from the
 * last discrete event alone. That left two defects, both seen in the
 * 2026-09-06 live test:
 *
 * - Nothing ever resynced a client. Whatever error the anchor carried (upload
 *   lag, whole-second rounding) stayed on screen until the next score or
 *   whistle.
 * - The shot clock was counted down off the game clock's running flag. A shot
 *   clock held at 24 after a basket, while the game clock keeps running, ran
 *   down on screen anyway and then stayed wrong by the length of the hold.
 *
 * The cost is small: one event per game-clock second, one per shot-clock
 * second, and tenths only inside the last 5 s of a possession. What is still
 * not relevant is a frame that changes nothing on screen (the panel repeats its
 * state about 30 times a second) and the game clock's sub-minute tenths, which
 * the clients interpolate between the whole-second anchors.
 */
export interface BroadcastChangeFields {
  scoreHome: number;
  scoreGuest: number;
  foulsHome: number;
  foulsGuest: number;
  timeoutsHome: number;
  timeoutsGuest: number;
  period: number;
  clockRunning: boolean;
  timeoutActive: boolean;
  clockSeconds: number | null;
  shotClock: number | null;
}

// shotClock is a float (fractional under 5 s); guard equality with an epsilon.
const SHOT_EPS = 0.01;

const DISCRETE_KEYS = [
  "scoreHome",
  "scoreGuest",
  "foulsHome",
  "foulsGuest",
  "timeoutsHome",
  "timeoutsGuest",
  "period",
  "clockRunning",
  "timeoutActive",
] as const satisfies ReadonlyArray<keyof BroadcastChangeFields>;

export function broadcastRelevantChange(
  prev: BroadcastChangeFields | null,
  next: BroadcastChangeFields,
): boolean {
  if (!prev) return true;
  if (DISCRETE_KEYS.some((k) => prev[k] !== next[k])) return true;

  // Shot clock: any change, in either direction, plus the on/off null toggle.
  if ((prev.shotClock == null) !== (next.shotClock == null)) return true;
  if (
    prev.shotClock != null &&
    next.shotClock != null &&
    Math.abs(next.shotClock - prev.shotClock) > SHOT_EPS
  ) {
    return true;
  }

  // Game clock: each whole second (clockSeconds is floored by the decoder, so
  // no epsilon), which also covers a referee correction or period reset.
  return prev.clockSeconds !== next.clockSeconds;
}
