import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { clubDayAnchor, clubTimeAnchor } from "@dragons/shared";
import { formatGermanDateTime, withGermanDates } from "./german-dates";

// A non-Berlin zone: the helper must pin the club zone itself rather than
// inherit a correct answer from the machine running the test.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/Los_Angeles";
});
afterAll(() => {
  process.env.TZ = originalTz;
});

const day = clubDayAnchor("2026-12-06");
const evening = new Date("2026-12-06T17:30:45Z"); // 18:30:45 in Berlin

describe("formatGermanDateTime", () => {
  it("writes numeric dates day-first with dots in an English UI", () => {
    expect(formatGermanDateTime("en", day, "short")).toBe("06.12.2026");
    expect(formatGermanDateTime("en", day, "dateOnly")).toBe("06.12.2026");
  });

  it("uses the 24-hour clock in an English UI", () => {
    expect(formatGermanDateTime("en", evening, "matchTime")).toBe("18:30");
    expect(formatGermanDateTime("en", evening, "timeOnly")).toBe("18:30:45");
    expect(formatGermanDateTime("en", evening, "full")).toBe("06.12.2026, 18:30");
  });

  it("keeps weekday and month names in the UI language", () => {
    expect(formatGermanDateTime("en", day, "matchDate")).toBe("Sun, 06.12.26");
    expect(formatGermanDateTime("en", evening, "syncTimestamp")).toBe("6. Dec, 18:30");
    expect(
      formatGermanDateTime("en", day, { weekday: "short", day: "numeric", month: "short" }),
    ).toBe("Sun, 6. Dec");
    expect(formatGermanDateTime("en", day, { month: "long", year: "numeric" })).toBe(
      "December 2026",
    );
  });

  it("is plain German in a German UI", () => {
    expect(formatGermanDateTime("de", day, "matchDate")).toBe("So., 06.12.26");
    expect(formatGermanDateTime("de", evening, "syncTimestamp")).toBe("6. Dez., 18:30");
  });

  it("reads instants in the club zone, not the device zone", () => {
    // 23:30 UTC on the 5th is already the 6th in Berlin.
    expect(formatGermanDateTime("en", new Date("2026-12-05T23:30:00Z"), "short")).toBe(
      "06.12.2026",
    );
    expect(formatGermanDateTime("en", clubTimeAnchor("18:30:00", "2026-07-04"), "matchTime")).toBe(
      "18:30",
    );
  });

  it("applies overrides on top of a named format", () => {
    expect(formatGermanDateTime("en", day, "short", { year: "2-digit" })).toBe("06.12.26");
  });

  it("falls back to the default date format without options", () => {
    expect(formatGermanDateTime("en", day)).toBe("6.12.2026");
  });
});

describe("withGermanDates", () => {
  const intlFormat = { dateTime: vi.fn(() => "from next-intl"), relativeTime: vi.fn() };

  it("leaves next-intl's formatter untouched for German", () => {
    expect(withGermanDates(intlFormat, "de")).toBe(intlFormat);
  });

  it("replaces only dateTime for other locales", () => {
    const wrapped = withGermanDates(intlFormat, "en");
    expect(wrapped.dateTime(day, "short")).toBe("06.12.2026");
    expect(wrapped.dateTime(day, { day: "2-digit", month: "2-digit" })).toBe("06.12.");
    expect(intlFormat.dateTime).not.toHaveBeenCalled();
    expect(wrapped.relativeTime).toBe(intlFormat.relativeTime);
  });
});
