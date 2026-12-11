import { describe, expect, it } from "vitest";
import {
  formatGameClock,
  interpolate,
  isStale,
  shouldDim,
  STALE_MS,
  type ClockAnchor,
} from "./clock-interpolation";

describe("formatGameClock", () => {
  it("renders MM:SS at or above one minute (ceil to the whole second)", () => {
    expect(formatGameClock(600_000)).toBe("10:00");
    expect(formatGameClock(60_000)).toBe("01:00");
    expect(formatGameClock(329_500)).toBe("05:30"); // ceil(329.5)=330
  });
  it("renders S.t tenths under a minute (floor to a tenth)", () => {
    expect(formatGameClock(59_900)).toBe("59.9");
    expect(formatGameClock(42_750)).toBe("42.7");
    expect(formatGameClock(0)).toBe("0.0");
  });
});

function anchor(o: Partial<ClockAnchor> = {}): ClockAnchor {
  return {
    clockMs: 300_000,
    clockText: "05:00",
    clockRunning: true,
    anchorAt: 1_000,
    ...o,
  };
}

describe("interpolate", () => {
  it("counts the game clock down from the anchor while running", () => {
    expect(interpolate(anchor(), 3_000)).toBe("04:58"); // 2s later
  });
  it("advances the sub-minute tenths between whole-second anchors", () => {
    expect(interpolate(anchor({ clockMs: 45_900, clockText: "45.9" }), 1_300)).toBe("45.6");
  });
  it("holds server text when the clock is stopped", () => {
    expect(interpolate(anchor({ clockRunning: false, clockText: "05:00" }), 9_000)).toBe("05:00");
  });
  it("holds server text when the anchor has no clock value", () => {
    expect(interpolate(anchor({ clockMs: null, clockText: "--:--" }), 9_000)).toBe("--:--");
  });
  it("clamps at zero", () => {
    expect(interpolate(anchor({ clockMs: 1_000 }), 11_000)).toBe("0.0"); // 10s later
  });
  it("does not run backwards when now precedes the anchor", () => {
    expect(interpolate(anchor(), 0)).toBe("05:00");
  });
});

describe("isStale", () => {
  it("is true once the gap exceeds STALE_MS", () => {
    expect(isStale(anchor({ anchorAt: 0 }), STALE_MS - 1)).toBe(false);
    expect(isStale(anchor({ anchorAt: 0 }), STALE_MS)).toBe(false); // exact boundary holds
    expect(isStale(anchor({ anchorAt: 0 }), STALE_MS + 1)).toBe(true);
  });
});

describe("shouldDim", () => {
  it("always dims when the server flags stale", () => {
    expect(shouldDim(true, null, 0)).toBe(true);
    expect(shouldDim(true, anchor({ clockRunning: false, anchorAt: 0 }), 0)).toBe(true);
  });

  it("dims a running clock that has gone silent past the window (dead feed)", () => {
    expect(
      shouldDim(false, anchor({ clockRunning: true, anchorAt: 0 }), STALE_MS + 1),
    ).toBe(true);
  });

  it("does NOT dim a legitimately stopped clock, however long the silence", () => {
    expect(
      shouldDim(false, anchor({ clockRunning: false, anchorAt: 0 }), STALE_MS + 60_000),
    ).toBe(false);
  });

  it("does not dim a running clock that is still fresh, or with no anchor", () => {
    expect(
      shouldDim(false, anchor({ clockRunning: true, anchorAt: 0 }), STALE_MS - 1),
    ).toBe(false);
    expect(shouldDim(false, null, 0)).toBe(false);
  });
});
