import { describe, expect, it } from "vitest";

import { bandEdge, bandRows, isPortrait } from "./team-band";

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("bandRows", () => {
  it("fills two bands of five from the club's ten teams, in order", () => {
    expect(bandRows(range(10))).toEqual([
      [1, 2, 3, 4, 5],
      [6, 7, 8, 9, 10],
    ]);
  });

  it("keeps a short list in one band", () => {
    expect(bandRows(range(3))).toEqual([[1, 2, 3]]);
    expect(bandRows(range(5))).toEqual([[1, 2, 3, 4, 5]]);
  });

  it("balances the bands instead of leaving one tile over", () => {
    expect(bandRows(range(6)).map((row) => row.length)).toEqual([3, 3]);
    expect(bandRows(range(9)).map((row) => row.length)).toEqual([5, 4]);
    expect(bandRows(range(11)).map((row) => row.length)).toEqual([4, 4, 3]);
  });

  it("returns no bands for no teams", () => {
    expect(bandRows([])).toEqual([]);
  });

  it("honours a custom band size and never divides by zero", () => {
    expect(bandRows(range(4), 2)).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(bandRows(range(2), 0)).toEqual([[1], [2]]);
  });
});

describe("bandEdge", () => {
  it("cuts the first tile on the right, the last on the left, the rest on both", () => {
    expect([0, 1, 2, 3, 4].map((i) => bandEdge(i, 5))).toEqual([
      "right",
      "both",
      "both",
      "both",
      "left",
    ]);
  });

  it("cuts a pair once, where the two tiles meet", () => {
    expect([bandEdge(0, 2), bandEdge(1, 2)]).toEqual(["right", "left"]);
  });

  it("leaves a lone tile uncut", () => {
    expect(bandEdge(0, 1)).toBe("none");
  });
});

describe("isPortrait", () => {
  it("is true for the 4:5 team photos", () => {
    expect(isPortrait({ width: 1080, height: 1350 })).toBe(true);
  });

  it("is false for landscape and square uploads", () => {
    expect(isPortrait({ width: 1920, height: 1280 })).toBe(false);
    expect(isPortrait({ width: 2048, height: 2048 })).toBe(false);
  });

  it("treats missing dimensions or a missing image as landscape", () => {
    expect(isPortrait({ width: null, height: 1350 })).toBe(false);
    expect(isPortrait({ width: 1080 })).toBe(false);
    expect(isPortrait(null)).toBe(false);
    expect(isPortrait(undefined)).toBe(false);
  });
});
