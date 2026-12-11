import { describe, expect, it } from "vitest";
import {
  broadcastRelevantChange,
  type BroadcastChangeFields,
} from "./broadcast-change";

function base(overrides: Partial<BroadcastChangeFields> = {}): BroadcastChangeFields {
  return {
    scoreHome: 10,
    scoreGuest: 8,
    foulsHome: 1,
    foulsGuest: 2,
    timeoutsHome: 2,
    timeoutsGuest: 1,
    period: 2,
    clockRunning: true,
    timeoutActive: false,
    clockSeconds: 300,
    shotClock: 18,
    ...overrides,
  };
}

describe("broadcastRelevantChange", () => {
  it("is true on the first frame (no previous)", () => {
    expect(broadcastRelevantChange(null, base())).toBe(true);
  });

  it("is false when nothing changed", () => {
    expect(broadcastRelevantChange(base(), base())).toBe(false);
  });

  it("is true when a discrete field changes", () => {
    expect(broadcastRelevantChange(base(), base({ scoreHome: 12 }))).toBe(true);
    expect(broadcastRelevantChange(base(), base({ clockRunning: false }))).toBe(true);
    expect(broadcastRelevantChange(base(), base({ timeoutActive: true }))).toBe(true);
  });

  it("is true when the shot clock resets (increases)", () => {
    expect(broadcastRelevantChange(base({ shotClock: 4 }), base({ shotClock: 24 }))).toBe(true);
    expect(broadcastRelevantChange(base({ shotClock: 8 }), base({ shotClock: 14 }))).toBe(true);
  });

  it("is true when the shot clock toggles on/off", () => {
    expect(broadcastRelevantChange(base({ shotClock: null }), base({ shotClock: 24 }))).toBe(true);
    expect(broadcastRelevantChange(base({ shotClock: 12 }), base({ shotClock: null }))).toBe(true);
  });

  it("is true on a game-clock correction (increase)", () => {
    expect(broadcastRelevantChange(base({ clockSeconds: 290 }), base({ clockSeconds: 300 }))).toBe(true);
  });

  // A countdown tick used to be suppressed and left to client interpolation.
  // That made every anchor error permanent until the next score or whistle, and
  // it could not express a shot clock held at 24 while the game clock runs.
  it("is true on each whole-second tick of the game clock (resync)", () => {
    expect(broadcastRelevantChange(base({ clockSeconds: 300 }), base({ clockSeconds: 299 }))).toBe(true);
  });

  it("is true on each shot-clock tick, whole seconds and tenths", () => {
    expect(broadcastRelevantChange(base({ shotClock: 18 }), base({ shotClock: 17 }))).toBe(true);
    expect(broadcastRelevantChange(base({ shotClock: 4.7 }), base({ shotClock: 4.6 }))).toBe(true);
  });

  it("is false when the shot clock differs only by float noise", () => {
    expect(broadcastRelevantChange(base({ shotClock: 4.7 }), base({ shotClock: 4.7000001 }))).toBe(false);
  });

  it("is false while a held shot clock repeats and the game clock second is unchanged", () => {
    expect(broadcastRelevantChange(base({ shotClock: 24 }), base({ shotClock: 24 }))).toBe(false);
  });
});
