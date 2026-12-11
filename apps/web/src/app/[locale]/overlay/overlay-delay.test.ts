import { describe, expect, it } from "vitest";
import { parseDelayMs } from "./overlay-delay";

describe("parseDelayMs", () => {
  it("reads milliseconds", () => {
    expect(parseDelayMs("6000")).toBe(6000);
    expect(parseDelayMs("1500.4")).toBe(1500);
  });

  it("means no delay when absent or unusable", () => {
    expect(parseDelayMs(undefined)).toBe(0);
    expect(parseDelayMs("")).toBe(0);
    expect(parseDelayMs("abc")).toBe(0);
    expect(parseDelayMs("-500")).toBe(0);
    expect(parseDelayMs("0")).toBe(0);
  });

  it("caps the delay at one minute", () => {
    expect(parseDelayMs("999999")).toBe(60_000);
  });

  it("takes the first value of a repeated parameter", () => {
    expect(parseDelayMs(["2000", "9000"])).toBe(2000);
  });
});
