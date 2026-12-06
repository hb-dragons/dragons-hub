import { describe, expect, it } from "vitest";
import { fitSheetBottomPadding } from "./sheet-padding";

describe("fitSheetBottomPadding", () => {
  const base = 16;
  const insetBottom = 34;

  it("leaves the home-indicator inset to the system on iOS 26, where sheets float", () => {
    expect(fitSheetBottomPadding({ os: "ios", osVersion: "26.3", base, insetBottom })).toBe(16);
  });

  it("does the same on later versions", () => {
    expect(fitSheetBottomPadding({ os: "ios", osVersion: "27.0", base, insetBottom })).toBe(16);
  });

  it("clears the indicator itself on earlier iOS, where the sheet meets the edge", () => {
    expect(fitSheetBottomPadding({ os: "ios", osVersion: "18.5", base, insetBottom })).toBe(50);
    expect(fitSheetBottomPadding({ os: "ios", osVersion: "16.4", base, insetBottom })).toBe(50);
  });

  it("clears the system bar itself on Android, whose version is an API level", () => {
    expect(fitSheetBottomPadding({ os: "android", osVersion: 36, base, insetBottom })).toBe(50);
  });

  it("keeps the inset when the version cannot be read", () => {
    expect(fitSheetBottomPadding({ os: "ios", osVersion: "", base, insetBottom })).toBe(50);
  });
});
