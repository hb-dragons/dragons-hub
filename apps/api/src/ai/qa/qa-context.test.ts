import { describe, expect, it, vi, beforeAll, beforeEach, afterAll } from "vitest";

const dbHolder = vi.hoisted(() => ({ ref: null as unknown }));

vi.mock("../../config/database", () => ({
  getDb: () =>
    new Proxy(
      {},
      { get: (_target, prop) => (dbHolder.ref as Record<string | symbol, unknown>)[prop] },
    ),
}));

// --- Imports (after mocks) ---
import { KNOWLEDGE_WARN_CHARS, loadQaPromptContext } from "./qa-context";
import { buildClubQaSystemPrompt } from "./qa-system-prompt";
import { logger } from "../../config/logger";
import { setupTestDb, resetTestDb, closeTestDb, type TestDbContext } from "../../test/setup-test-db";

let ctx: TestDbContext;

beforeAll(async () => {
  ctx = await setupTestDb();
  dbHolder.ref = ctx.db;
});

beforeEach(async () => {
  await resetTestDb(ctx);
});

afterAll(async () => {
  await closeTestDb(ctx);
});

async function one(sql: string, params: unknown[]): Promise<number> {
  const r = await ctx.client.query<{ id: number }>(`${sql} RETURNING id`, params);
  return r.rows[0]!.id;
}

const season = (name: string, status: string, start: string | null = null, end: string | null = null) =>
  one(`INSERT INTO seasons (name, status, start_date, end_date) VALUES ($1, $2, $3, $4)`, [name, status, start, end]);

const league = (apiId: number, name: string, seasonId: number) =>
  one(
    `INSERT INTO leagues (api_liga_id, liga_nr, name, season_id, season_name, season_ref_id, is_tracked)
     VALUES ($1, $1, $2, 2026, 's', $3, true)`,
    [apiId, name, seasonId],
  );

const team = (permanentId: number, name: string, own = true, nameShort: string | null = null) =>
  one(
    `INSERT INTO teams (api_team_permanent_id, season_team_id, team_competition_id, name, name_short, club_id, is_own_club)
     VALUES ($1, 1, 1, $2, $3, 100, $4)`,
    [permanentId, name, nameShort, own],
  );

const entry = (
  teamId: number,
  seasonId: number,
  o: { leagueId?: number; customName?: string; order?: number } = {},
) =>
  one(
    `INSERT INTO team_entries (team_id, season_id, league_id, custom_name, display_order) VALUES ($1, $2, $3, $4, $5)`,
    [teamId, seasonId, o.leagueId ?? null, o.customName ?? null, o.order ?? 0],
  );

const person = (first: string) =>
  one(`INSERT INTO staff_people (first_name, last_name) VALUES ($1, 'Test')`, [first]);

const staff = (entryId: number, personId: number, role: string) =>
  one(`INSERT INTO team_staff (team_entry_id, person_id, role) VALUES ($1, $2, $3)`, [entryId, personId, role]);

describe("loadQaPromptContext", () => {
  it("returns the active season, its own-club roster in display order, and the user's teams", async () => {
    const old = await season("2025/26", "archived");
    const active = await season("2026/27", "active", "2026-09-01", "2027-06-30");
    const ol = await league(1, "Oberliga", active);

    const herren = await team(4711, "Hannover Dragons Herren 1", true, "Herren 1");
    const u16 = await team(4712, "Hannover Dragons U16");
    const foreign = await team(9999, "Other Club", false);

    const herrenEntry = await entry(herren, active, { leagueId: ol, order: 2 });
    const u16Entry = await entry(u16, active, { customName: "U16 Mixed", order: 1 });
    await entry(foreign, active);
    const oldEntry = await entry(herren, old);

    const kim = await person("Kim");
    await staff(herrenEntry, kim, "trainer");
    await staff(u16Entry, kim, "co_trainer");
    // Last season's assignment must not count.
    await staff(oldEntry, kim, "co_trainer");

    const result = await loadQaPromptContext({ name: " Kim Test ", role: "coach,bogus", personId: kim });

    expect(result.season).toEqual({ name: "2026/27", startDate: "2026-09-01", endDate: "2027-06-30" });
    expect(result.roster).toEqual([
      { name: "U16 Mixed", teamApiId: 4712, leagueName: null },
      { name: "Herren 1", teamApiId: 4711, leagueName: "Oberliga" },
    ]);
    expect(result.user).toEqual({
      name: "Kim Test",
      roles: ["coach"],
      teams: [
        { name: "U16 Mixed", teamApiId: 4712, leagueName: null, role: "co_trainer" },
        { name: "Herren 1", teamApiId: 4711, leagueName: "Oberliga", role: "trainer" },
      ],
    });
  });

  it("gives a user with no person link, no role and no name an empty profile", async () => {
    const active = await season("2026/27", "active");
    await entry(await team(4711, "Herren 1"), active);

    const result = await loadQaPromptContext({});

    expect(result.roster).toHaveLength(1);
    expect(result.user).toEqual({ name: null, roles: [], teams: [] });
  });

  it("gives a linked person with no assignment this season no teams", async () => {
    const active = await season("2026/27", "active");
    await entry(await team(4711, "Herren 1"), active);
    const kim = await person("Kim");

    const result = await loadQaPromptContext({ name: "Kim", role: null, personId: kim });

    expect(result.user.teams).toEqual([]);
  });

  it("returns no season and no roster when no season is active", async () => {
    await season("2025/26", "archived");

    const result = await loadQaPromptContext({ name: "Kim", role: "admin", personId: 1 });

    expect(result).toEqual({
      season: null,
      roster: [],
      user: { name: "Kim", roles: ["admin"], teams: [] },
      knowledge: [],
      sensitiveTitles: [],
      reader: { roles: ["admin"], teamIds: [] },
    });
  });
});

const knowledge = (title: string, body: string, o: { roles?: string[]; team?: number; sensitive?: boolean; until?: string } = {}) =>
  one(
    `INSERT INTO knowledge_entries (title, body, category, audience_roles, audience_team_id, sensitive, valid_until)
     VALUES ($1, $2, 'Halle', $3, $4, $5, $6)`,
    [title, body, o.roles ?? [], o.team ?? null, o.sensitive ?? false, o.until ?? null],
  );

describe("loadQaPromptContext knowledge", () => {
  const NOW = new Date("2026-12-09T12:00:00Z");

  async function promptFor(user: Parameters<typeof loadQaPromptContext>[0]) {
    return buildClubQaSystemPrompt({ now: NOW, context: await loadQaPromptContext(user, NOW) });
  }

  it("puts an entry for every member into any signed-in user's prompt", async () => {
    await knowledge("Ballwagen", "Der Ballwagen steht im Geräteraum links.");

    expect(await promptFor({})).toContain("Der Ballwagen steht im Geräteraum links.");
    expect(await promptFor({ role: "coach" })).toContain("Der Ballwagen steht im Geräteraum links.");
  });

  it("puts a coach entry into a coach's prompt and keeps it out of a plain member's", async () => {
    await knowledge("Hallenschlüssel", "Den Schlüssel hat der Hausmeister, Tel. intern.", { roles: ["coach"] });

    expect(await promptFor({ role: "coach" })).toContain("Den Schlüssel hat der Hausmeister");
    const memberPrompt = await promptFor({});
    expect(memberPrompt).not.toContain("Hallenschlüssel");
    expect(memberPrompt).not.toContain("Hausmeister");
  });

  it("limits a team entry to that team's staff this season", async () => {
    const active = await season("2026/27", "active");
    const u14 = await team(4714, "U14");
    const u14Entry = await entry(u14, active);
    await knowledge("U14 Elternabend", "Freitag 19 Uhr.", { team: u14 });
    const kim = await person("Kim");
    await staff(u14Entry, kim, "trainer");

    expect(await promptFor({ role: "coach", personId: kim })).toContain("Freitag 19 Uhr.");
    expect(await promptFor({ role: "coach" })).not.toContain("Freitag 19 Uhr.");
  });

  it("keeps expired entries and every sensitive value out of every prompt", async () => {
    await knowledge("Alt", "Abgelaufener Text.", { until: "2026-12-08" });
    await knowledge("Schrank-PIN", "4711-geheim", { sensitive: true });

    const adminPrompt = await promptFor({ role: "admin" });
    expect(adminPrompt).not.toContain("Abgelaufener Text.");
    expect(adminPrompt).not.toContain("4711-geheim");
    expect(await promptFor({ role: "coach" })).not.toContain("4711-geheim");
  });

  it("names a sensitive entry by title to a coach and hides it from a plain member", async () => {
    const id = await knowledge("Schrank-PIN", "4711-geheim", { sensitive: true });

    const coach = await loadQaPromptContext({ role: "coach" }, NOW);
    expect(coach.sensitiveTitles).toEqual([{ id, title: "Schrank-PIN", category: "Halle" }]);
    expect(coach.reader).toEqual({ roles: ["coach"], teamIds: [] });
    expect(await promptFor({ role: "coach" })).toContain(`- [${id}] Schrank-PIN (Halle)`);

    const memberPrompt = await promptFor({});
    expect(memberPrompt).not.toContain("Schrank-PIN");
    expect(memberPrompt).not.toContain("Sensitive club entries");
  });

  it("warns once the inlined knowledge passes the size threshold", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    await knowledge("Klein", "kurz");
    await loadQaPromptContext({}, NOW);
    expect(warn).not.toHaveBeenCalled();

    await knowledge("Groß", "x".repeat(KNOWLEDGE_WARN_CHARS));
    await loadQaPromptContext({}, NOW);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ entries: 2, chars: expect.any(Number) }),
      expect.stringMatching(/knowledge/i),
    );
    warn.mockRestore();
  });
});
