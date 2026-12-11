import { describe, expect, it, vi, beforeAll, beforeEach, afterAll } from "vitest";

// A non-Berlin zone, so a Berlin-day bug cannot pass by matching the host clock.
vi.stubEnv("TZ", "America/Los_Angeles");

const dbHolder = vi.hoisted(() => ({ ref: null as unknown }));

vi.mock("../../config/database", () => ({
  getDb: () =>
    new Proxy(
      {},
      { get: (_target, prop) => (dbHolder.ref as Record<string | symbol, unknown>)[prop] },
    ),
}));

// --- Imports (after mocks) ---
import { findVenues, getHallTimes, getTeamLeagueTable, getTeamStaff } from "./club-info.service";
import { invalidateActiveSeasonCache } from "../admin/season.service";
import { setupTestDb, resetTestDb, closeTestDb, type TestDbContext } from "../../test/setup-test-db";

let ctx: TestDbContext;

beforeAll(async () => {
  ctx = await setupTestDb();
  dbHolder.ref = ctx.db;
});

beforeEach(async () => {
  await resetTestDb(ctx);
  invalidateActiveSeasonCache();
});

afterAll(async () => {
  await closeTestDb(ctx);
});

async function one(sql: string, params: unknown[]): Promise<number> {
  const r = await ctx.client.query<{ id: number }>(`${sql} RETURNING id`, params);
  return r.rows[0]!.id;
}

const season = (name: string, status: string) =>
  one(`INSERT INTO seasons (name, status) VALUES ($1, $2)`, [name, status]);

const league = (apiId: number, name: string, seasonId: number) =>
  one(
    `INSERT INTO leagues (api_liga_id, liga_nr, name, season_id, season_name, season_ref_id, is_tracked)
     VALUES ($1, $1, $2, 2026, 's', $3, true)`,
    [apiId, name, seasonId],
  );

const team = (permanentId: number, name: string, own: boolean) =>
  one(
    `INSERT INTO teams (api_team_permanent_id, season_team_id, team_competition_id, name, club_id, is_own_club)
     VALUES ($1, 1, 1, $2, $3, $4)`,
    [permanentId, name, own ? 100 : 200, own],
  );

const entry = (teamId: number, seasonId: number, leagueId: number | null, customName: string | null = null) =>
  one(
    `INSERT INTO team_entries (team_id, season_id, league_id, custom_name) VALUES ($1, $2, $3, $4)`,
    [teamId, seasonId, leagueId, customName],
  );

const venue = (
  apiId: number,
  name: string,
  o: { street?: string; postalCode?: string; city?: string; lat?: string; lng?: string } = {},
) =>
  one(
    `INSERT INTO venues (api_id, name, street, postal_code, city, latitude, longitude)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [apiId, name, o.street ?? null, o.postalCode ?? null, o.city ?? null, o.lat ?? null, o.lng ?? null],
  );

let nextMatchId = 1;
const game = (home: number, guest: number, date: string, leagueId: number, venueId: number | null) =>
  one(
    `INSERT INTO matches (api_match_id, match_no, match_day, kickoff_date, kickoff_time,
       home_team_api_id, guest_team_api_id, league_id, venue_id)
     VALUES ($1, $1, 1, $2, '18:00:00', $3, $4, $5, $6)`,
    [nextMatchId++, date, home, guest, leagueId, venueId],
  );

const hallTime = (
  venueId: number,
  date: string,
  kind: "open" | "closed",
  window: [string, string] | null,
  note: string | null = null,
) =>
  ctx.client.query(
    `INSERT INTO venue_hall_times (venue_id, date, start_time, end_time, kind, note, source)
     VALUES ($1, $2, $3, $4, $5, $6, 'manual')`,
    [venueId, date, window?.[0] ?? null, window?.[1] ?? null, kind, note],
  );

const person = (first: string, last: string, o: { phone?: string; email?: string; licence?: string } = {}) =>
  one(
    `INSERT INTO staff_people (first_name, last_name, phone, email, licence) VALUES ($1, $2, $3, $4, $5)`,
    [first, last, o.phone ?? null, o.email ?? null, o.licence ?? null],
  );

const staff = (entryId: number, personId: number, role: "trainer" | "co_trainer") =>
  ctx.client.query(`INSERT INTO team_staff (team_entry_id, person_id, role) VALUES ($1, $2, $3)`, [
    entryId,
    personId,
    role,
  ]);

const standing = (leagueId: number, teamApiId: number, position: number, won: number, lost: number, points: number) =>
  ctx.client.query(
    `INSERT INTO standings (league_id, team_api_id, position, played, won, lost, league_points)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [leagueId, teamApiId, position, won + lost, won, lost, points],
  );

const DAMEN = 1;
const U14 = 2;
const RIVAL = 9;
const NOW = new Date("2026-01-20T12:00:00Z");

describe("findVenues", () => {
  it("answers the hall of a game with name, address and a map link", async () => {
    const s = await season("2025/26", "active");
    const l = await league(500, "Oberliga", s);
    await team(DAMEN, "Dragons Damen", true);
    await team(RIVAL, "Rivals", false);
    const hall = await venue(1, "Sporthalle Nord", { street: "Hallenweg 1", postalCode: "12345", city: "Musterstadt" });
    const matchId = await game(DAMEN, RIVAL, "2026-01-24", l, hall);

    expect(await findVenues({ matchId })).toEqual([
      {
        name: "Sporthalle Nord",
        address: "Hallenweg 1, 12345 Musterstadt",
        mapUrl: "https://www.google.com/maps/search/?api=1&query=Hallenweg%201%2C%2012345%20Musterstadt",
      },
    ]);
  });

  it("prefers coordinates for the map link and finds a venue by part of its name", async () => {
    await venue(1, "Sporthalle Nord", { lat: "52.5200000", lng: "13.4050000" });
    await venue(2, "Halle Süd");

    expect(await findVenues({ name: "nord" })).toEqual([
      {
        name: "Sporthalle Nord",
        address: null,
        mapUrl: "https://www.google.com/maps/search/?api=1&query=52.5200000,13.4050000",
      },
    ]);
  });

  it("returns nothing for an unknown venue and for a game of two other clubs", async () => {
    const s = await season("2025/26", "active");
    const l = await league(500, "Oberliga", s);
    await team(RIVAL, "Rivals", false);
    await team(8, "Others", false);
    const hall = await venue(1, "Fremde Halle", { city: "Anderswo" });
    const foreign = await game(RIVAL, 8, "2026-01-24", l, hall);

    expect(await findVenues({ name: "Nichtda" })).toEqual([]);
    expect(await findVenues({ matchId: foreign })).toEqual([]);
  });
});

describe("getHallTimes", () => {
  async function seedHalls() {
    const s = await season("2025/26", "active");
    const l = await league(500, "Oberliga", s);
    await team(U14, "Dragons U14", true);
    await team(RIVAL, "Rivals", false);
    const nord = await venue(1, "Sporthalle Nord");
    const sued = await venue(2, "Halle Süd");
    await game(U14, RIVAL, "2026-01-10", l, nord); // the U14's home hall
    await game(RIVAL, U14, "2026-01-17", l, sued); // an away hall
    return { nord, sued };
  }

  it("lists a team's home hall times from today for two weeks by default", async () => {
    const { nord, sued } = await seedHalls();
    await hallTime(nord, "2026-01-19", "open", ["17:00:00", "22:00:00"]); // yesterday
    await hallTime(nord, "2026-01-21", "open", ["17:00:00", "22:00:00"]);
    await hallTime(nord, "2026-01-28", "closed", null, "Schulveranstaltung");
    await hallTime(nord, "2026-02-04", "open", ["17:00:00", "22:00:00"]); // beyond two weeks
    await hallTime(sued, "2026-01-21", "open", ["18:00:00", "20:00:00"]);

    expect(await getHallTimes({ teamApiId: U14 }, NOW)).toEqual({
      from: "2026-01-20",
      to: "2026-02-02",
      halls: [
        {
          venue: "Sporthalle Nord",
          days: [
            { date: "2026-01-21", weekday: "wednesday", from: "17:00", to: "22:00", closed: false, note: null },
            { date: "2026-01-28", weekday: "wednesday", from: null, to: null, closed: true, note: "Schulveranstaltung" },
          ],
        },
      ],
      moreResults: false,
    });
  });

  it("reads one venue by name over a given period", async () => {
    const { sued } = await seedHalls();
    await hallTime(sued, "2026-03-02", "open", ["18:00:00", "20:00:00"]);

    const r = await getHallTimes({ venue: "süd", dateFrom: "2026-03-01", dateTo: "2026-03-31" }, NOW);

    expect(r.halls).toEqual([
      {
        venue: "Halle Süd",
        days: [{ date: "2026-03-02", weekday: "monday", from: "18:00", to: "20:00", closed: false, note: null }],
      },
    ]);
  });

  it("is empty when the club holds no hall time in the period", async () => {
    await seedHalls();

    expect(await getHallTimes({ teamApiId: U14 }, NOW)).toMatchObject({ halls: [], moreResults: false });
  });

  it("caps the days and says so", async () => {
    const { nord } = await seedHalls();
    for (let d = 1; d <= 9; d++) await hallTime(nord, `2026-03-0${d}`, "open", ["17:00:00", "22:00:00"]);

    const r = await getHallTimes({ venue: "Nord", dateFrom: "2026-03-01", dateTo: "2026-03-31" }, NOW, 5);

    expect(r.halls[0]!.days).toHaveLength(5);
    expect(r.moreResults).toBe(true);
  });
});

describe("getTeamStaff", () => {
  it("lists a team's coaches with what the public site shows, never contact data", async () => {
    const s = await season("2025/26", "active");
    const damen = await team(DAMEN, "Dragons Damen", true);
    const e = await entry(damen, s, null);
    await staff(e, await person("Bea", "Zett", { phone: "0170 123", email: "bea@example.org", licence: "C" }), "co_trainer");
    await staff(e, await person("Anna", "Alpha", { phone: "0171 456" }), "trainer");

    const r = await getTeamStaff(DAMEN);

    expect(r).toEqual([
      { name: "Anna Alpha", role: "trainer", licence: null },
      { name: "Bea Zett", role: "co_trainer", licence: "C" },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/0170|0171|example\.org/);
  });

  it("is empty for a team with no staff this season", async () => {
    const old = await season("2024/25", "archived");
    await season("2025/26", "active");
    const damen = await team(DAMEN, "Dragons Damen", true);
    await staff(await entry(damen, old, null), await person("Old", "Coach"), "trainer");

    expect(await getTeamStaff(DAMEN)).toEqual([]);
  });
});

describe("getTeamLeagueTable", () => {
  it("returns the team's league table, slimmed, with the club's own team marked", async () => {
    const s = await season("2025/26", "active");
    const l = await league(500, "Oberliga Herren", s);
    const herren = await team(DAMEN, "Dragons Herren 1", true);
    await team(RIVAL, "Rivals", false);
    await entry(herren, s, l, "Herren 1");
    await standing(l, RIVAL, 1, 8, 1, 16);
    await standing(l, DAMEN, 2, 6, 3, 12);

    expect(await getTeamLeagueTable(DAMEN)).toEqual({
      league: "Oberliga Herren",
      table: [
        { position: 1, team: "Rivals", games: 9, wins: 8, losses: 1, points: 16, ownTeam: false },
        { position: 2, team: "Herren 1", games: 9, wins: 6, losses: 3, points: 12, ownTeam: true },
      ],
    });
  });

  it("returns null for a team without a league this season", async () => {
    const s = await season("2025/26", "active");
    await entry(await team(DAMEN, "Dragons Damen", true), s, null);

    expect(await getTeamLeagueTable(DAMEN)).toBeNull();
  });
});
