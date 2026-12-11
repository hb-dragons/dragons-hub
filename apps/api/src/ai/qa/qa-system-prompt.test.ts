import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildClubQaSystemPrompt } from "./qa-system-prompt";
import type { QaPromptContext } from "./qa-context";

const CONTEXT: QaPromptContext = {
  season: { name: "2026/27", startDate: "2026-09-01", endDate: "2027-06-30" },
  roster: [
    { name: "Herren 1", teamApiId: 4711, leagueName: "Oberliga" },
    { name: "U16", teamApiId: 4712, leagueName: null },
  ],
  user: {
    name: "Kim Coach",
    roles: ["coach", "teamManager"],
    teams: [{ name: "U16", teamApiId: 4712, leagueName: null, role: "trainer" }],
  },
  knowledge: [
    { title: "Ballwagen", category: "Halle", body: "Im Geräteraum links.", forEveryone: true },
    { title: "Trainerschlüssel", category: "Halle", body: "Beim Hausmeister.", forEveryone: false },
  ],
  sensitiveTitles: [],
  reader: { roles: ["coach", "teamManager"], teamIds: [] },
};

/** The value after `label:` on its calendar line. */
function line(prompt: string, label: string): string {
  const found = prompt.split("\n").find((l) => l.startsWith(`- ${label}:`));
  if (!found) throw new Error(`no "${label}" line`);
  return found.slice(label.length + 4);
}

describe("buildClubQaSystemPrompt", () => {
  it("scopes to the club, instructs tool use, and refuses off-topic", () => {
    const p = buildClubQaSystemPrompt({});
    expect(p).toMatch(/Dragons/);
    expect(p).toMatch(/tools/i);
    expect(p).toMatch(/refuse|decline|only answer/i);
    expect(p).toMatch(/don't have|do not have|don't know/i);
    expect(p).toMatch(/last sync/i);
  });

  it("asks the model to report a club question it cannot answer, but not an off-topic one", () => {
    const p = buildClubQaSystemPrompt({});
    expect(p).toMatch(/cannot be answered[^\n]*call report_unanswered once/);
    expect(p).toMatch(/Do not call it for off-topic questions/);
  });

  it("tells the model to answer in the user's language (German default)", () => {
    expect(buildClubQaSystemPrompt({})).toMatch(/German/);
    expect(buildClubQaSystemPrompt({ locale: "en" })).toMatch(/user's language|locale "en"/i);
  });

  it("puts the shared sections first and the user last, so the cacheable prefix is shared", () => {
    const p = buildClubQaSystemPrompt({ context: CONTEXT, now: new Date("2026-12-09T12:00:00Z") });
    const order = [
      "You are the assistant",
      "Club teams in the active season",
      "Club knowledge:",
      "Calendar (Europe/Berlin)",
      "Signed-in user:",
      "Club knowledge for this user:",
    ].map((s) =>
      p.indexOf(s),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("is identical up to the user section for two different users on the same day", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    const a = buildClubQaSystemPrompt({ context: CONTEXT, now });
    const b = buildClubQaSystemPrompt({
      context: {
        ...CONTEXT,
        user: { name: "Other", roles: [], teams: [] },
        knowledge: CONTEXT.knowledge.filter((k) => k.forEveryone),
      },
      now,
    });
    const cut = a.indexOf("Signed-in user");
    expect(b.slice(0, cut)).toBe(a.slice(0, cut));
  });

  describe("knowledge", () => {
    it("renders each entry with its title, category and markdown body", () => {
      const p = buildClubQaSystemPrompt({ context: CONTEXT });
      expect(p).toContain("Club knowledge:\n\n### Ballwagen (Halle)\nIm Geräteraum links.");
      expect(p).toContain("Club knowledge for this user:\n\n### Trainerschlüssel (Halle)\nBeim Hausmeister.");
      expect(p).toMatch(/Answer from it when it covers the question/);
    });

    it("says so when the user may see no entry", () => {
      const p = buildClubQaSystemPrompt({ context: { ...CONTEXT, knowledge: [] } });
      expect(p).toContain("Club knowledge: none.");
      expect(p).toContain("Club knowledge for this user: none.");
    });
  });

  describe("roster", () => {
    it("lists each team with the id the tools take, and the season", () => {
      const p = buildClubQaSystemPrompt({ context: CONTEXT });
      expect(p).toContain("active season 2026/27, 2026-09-01 to 2027-06-30");
      expect(p).toContain("- Herren 1 (teamApiId 4711), Oberliga");
      expect(p).toContain("- U16 (teamApiId 4712)\n");
      expect(p).toMatch(/Do not call a tool just to look up a team id/);
    });

    it("omits the span when the season has no dates", () => {
      const p = buildClubQaSystemPrompt({
        context: { ...CONTEXT, season: { name: "2026/27", startDate: null, endDate: null } },
      });
      expect(p).toContain("Club teams in the active season 2026/27:");
    });

    it("says so when the season has no teams", () => {
      const p = buildClubQaSystemPrompt({ context: { ...CONTEXT, roster: [] } });
      expect(p).toContain("2027-06-30:\n- none recorded");
    });

    it("says so when there is no active season", () => {
      const p = buildClubQaSystemPrompt({ context: { ...CONTEXT, season: null, roster: [] } });
      expect(p).toContain("there is no active season");
    });
  });

  describe("user", () => {
    it("states name, roles and teams, and how to read 'mein Team'", () => {
      const p = buildClubQaSystemPrompt({ context: CONTEXT });
      expect(p).toContain("- Name: Kim Coach");
      expect(p).toContain("- Roles: coach, teamManager");
      expect(p).toContain("- Teams: U16 (teamApiId 4712, trainer)");
      expect(p).toMatch(/exactly one team, use it without asking/);
    });

    it("still builds a working prompt for a user with no name, team or role", () => {
      const p = buildClubQaSystemPrompt({
        context: { ...CONTEXT, user: { name: null, roles: [], teams: [] } },
      });
      expect(p).toContain("- Name: unknown");
      expect(p).toContain("- Roles: none");
      expect(p).toContain("- Teams: none");
      expect(p).toContain("Club teams in the active season");
    });

    it("works with no context at all", () => {
      const p = buildClubQaSystemPrompt({ now: new Date("2026-12-09T12:00:00Z") });
      expect(p).toContain("there is no active season");
      expect(p).toContain("- Teams: none");
      expect(p).toContain("Today: Wednesday 2026-12-09");
    });
  });

  // A non-Berlin process zone, so any arithmetic on local Date components
  // would show up as a wrong day.
  describe.each(["UTC", "America/Los_Angeles", "Pacific/Kiritimati"])("calendar under TZ=%s", (tz) => {
    beforeEach(() => {
      vi.stubEnv("TZ", tz);
    });
    // `unstubAllEnvs`, not assignment: TZ is often unset, and assigning the
    // saved `undefined` back would set the literal string "undefined".
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    const cal = (iso: string) => buildClubQaSystemPrompt({ context: CONTEXT, now: new Date(iso) });

    it("on a weekday, this and next weekend are the coming Saturday and Sunday", () => {
      const p = cal("2026-12-09T12:00:00Z"); // Wednesday
      expect(line(p, "Today")).toBe("Wednesday 2026-12-09");
      expect(line(p, "Tomorrow")).toBe("2026-12-10");
      expect(line(p, "This week (Mon–Sun)")).toBe("2026-12-07 to 2026-12-13");
      expect(line(p, "Next week (Mon–Sun)")).toBe("2026-12-14 to 2026-12-20");
      expect(line(p, "This weekend (dieses Wochenende)")).toBe("2026-12-12 to 2026-12-13");
      expect(line(p, "Next weekend (nächstes Wochenende)")).toBe("2026-12-12 to 2026-12-13");
      expect(line(p, "The weekend after that (übernächstes Wochenende)")).toBe(
        "2026-12-19 to 2026-12-20",
      );
    });

    it("late on a Friday evening UTC it is already Saturday in Berlin", () => {
      // 23:30Z on Friday 11 Dec is 00:30 on Saturday 12 Dec in Berlin (CET).
      const p = cal("2026-12-11T23:30:00Z");
      expect(line(p, "Today")).toBe("Saturday 2026-12-12");
      expect(line(p, "This weekend (dieses Wochenende)")).toBe("2026-12-12 to 2026-12-13");
      expect(line(p, "Next weekend (nächstes Wochenende)")).toBe("2026-12-19 to 2026-12-20");
      expect(line(p, "This week (Mon–Sun)")).toBe("2026-12-07 to 2026-12-13");
    });

    it("on a Sunday the week started six days earlier and next weekend is the following one", () => {
      const p = cal("2026-12-13T10:00:00Z");
      expect(line(p, "Today")).toBe("Sunday 2026-12-13");
      expect(line(p, "This week (Mon–Sun)")).toBe("2026-12-07 to 2026-12-13");
      expect(line(p, "This weekend (dieses Wochenende)")).toBe("2026-12-12 to 2026-12-13");
      expect(line(p, "Next weekend (nächstes Wochenende)")).toBe("2026-12-19 to 2026-12-20");
      expect(line(p, "Tomorrow")).toBe("2026-12-14");
    });

    it("steps across the spring DST change without skipping a day", () => {
      // Clocks go forward on Sunday 28 March 2027.
      const p = cal("2027-03-26T12:00:00Z"); // Friday
      expect(line(p, "This weekend (dieses Wochenende)")).toBe("2027-03-27 to 2027-03-28");
      expect(line(p, "Next week (Mon–Sun)")).toBe("2027-03-29 to 2027-04-04");
    });
  });

  describe("sensitive entries", () => {
    it("lists titles with their ids last, and tells the model to fetch the value", () => {
      const p = buildClubQaSystemPrompt({
        context: { ...CONTEXT, sensitiveTitles: [{ id: 3, title: "Schrank-PIN", category: "Halle" }] },
      });

      expect(p.indexOf("Sensitive club entries")).toBeGreaterThan(p.indexOf("Club knowledge for this user:"));
      expect(p).toContain("- [3] Schrank-PIN (Halle)");
      expect(p).toMatch(/call get_secret_entry/);
    });

    it("leaves the section out entirely when the user may open none", () => {
      const p = buildClubQaSystemPrompt({ context: CONTEXT });

      expect(p).not.toContain("Sensitive club entries");
      expect(p).not.toContain("get_secret_entry");
      expect(p.endsWith("\n")).toBe(false);
    });
  });
});
