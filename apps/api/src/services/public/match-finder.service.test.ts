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
import { findClubMatches, getClubRecord, getTeamForm } from "./match-finder.service";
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
    `INSERT INTO leagues (api_liga_id, liga_nr, name, season_id, season_name, season_ref_id)
     VALUES ($1, $1, $2, 2026, 's', $3)`,
    [apiId, name, seasonId],
  );

const team = (permanentId: number, name: string, own: boolean) =>
  one(
    `INSERT INTO teams (api_team_permanent_id, season_team_id, team_competition_id, name, club_id, is_own_club)
     VALUES ($1, 1, 1, $2, $3, $4)`,
    [permanentId, name, own ? 100 : 200, own],
  );

const venue = (apiId: number, name: string) =>
  one(`INSERT INTO venues (api_id, name) VALUES ($1, $2)`, [apiId, name]);

interface GameSpec {
  home: number;
  guest: number;
  date: string;
  time?: string;
  leagueId: number;
  score?: [number, number];
  venueId?: number;
  venueNameOverride?: string;
  cancelled?: boolean;
  forfeited?: boolean;
  internalNotes?: string;
}

let nextMatchId = 1;
const game = (g: GameSpec) =>
  one(
    `INSERT INTO matches (api_match_id, match_no, match_day, kickoff_date, kickoff_time,
       home_team_api_id, guest_team_api_id, league_id, home_score, guest_score, venue_id,
       venue_name_override, is_cancelled, internal_notes, is_forfeited)
     VALUES ($1, $1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      nextMatchId++,
      g.date,
      g.time ?? "18:00:00",
      g.home,
      g.guest,
      g.leagueId,
      g.score?.[0] ?? null,
      g.score?.[1] ?? null,
      g.venueId ?? null,
      g.venueNameOverride ?? null,
      g.cancelled ?? false,
      g.internalNotes ?? null,
      g.forfeited ?? false,
    ],
  );

const override = (matchId: number, fieldName: string) =>
  ctx.client.query(`INSERT INTO match_overrides (match_id, field_name) VALUES ($1, $2)`, [
    matchId,
    fieldName,
  ]);

// Own teams 1 (Herren 1) and 2 (U16); 9 is a rival.
const HERREN = 1;
const U16 = 2;
const RIVAL = 9;
const NOW = new Date("2026-01-20T12:00:00Z");

async function seedClub() {
  const seasonId = await season("2025/26", "active");
  const leagueId = await league(500, "Oberliga", seasonId);
  await team(HERREN, "Dragons Herren 1", true);
  await team(U16, "Dragons U16", true);
  await team(RIVAL, "Rivals", false);
  return { seasonId, leagueId };
}

describe("findClubMatches", () => {
  it("returns a slim row per game with Berlin date and time, teams, league and venue", async () => {
    const { leagueId } = await seedClub();
    const hall = await venue(77, "Sporthalle Nord");
    await game({ home: U16, guest: RIVAL, date: "2026-01-24", time: "14:30:00", leagueId, venueId: hall });

    const r = await findClubMatches({}, NOW);

    expect(r).toEqual({
      games: [
        {
          id: expect.any(Number),
          date: "2026-01-24",
          weekday: "saturday",
          time: "14:30",
          home: "Dragons U16",
          guest: "Rivals",
          side: "home",
          league: "Oberliga",
          venue: "Sporthalle Nord",
          score: null,
          result: null,
          cancelled: false,
          forfeited: false,
          rescheduled: false,
        },
      ],
      total: 1,
      moreResults: false,
    });
  });
});

describe("findClubMatches filters", () => {
  it("answers 'U16 im Januar' with the U16's January games, Berlin days inclusive", async () => {
    const { leagueId } = await seedClub();
    await game({ home: U16, guest: RIVAL, date: "2026-01-03", leagueId });
    // Late on the last Berlin day of January: still January for the club.
    await game({ home: RIVAL, guest: U16, date: "2026-01-31", time: "23:30:00", leagueId });
    await game({ home: U16, guest: RIVAL, date: "2026-02-01", time: "00:15:00", leagueId });
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-10", leagueId });

    const r = await findClubMatches(
      { teamApiId: U16, dateFrom: "2026-01-01", dateTo: "2026-01-31" },
      NOW,
    );

    expect(r.games.map((g) => [g.date, g.time, g.side])).toEqual([
      ["2026-01-03", "18:00", "home"],
      ["2026-01-31", "23:30", "away"],
    ]);
  });

  it("without a period reads only the active season", async () => {
    const { leagueId } = await seedClub();
    const old = await league(400, "Old League", await season("2024/25", "archived"));
    await game({ home: HERREN, guest: RIVAL, date: "2025-01-10", leagueId: old });
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-10", leagueId });

    const r = await findClubMatches({}, NOW);

    expect(r.games.map((g) => g.date)).toEqual(["2026-01-10"]);
  });

  it("returns nothing without an active season and without a period", async () => {
    const old = await league(400, "Old League", await season("2024/25", "archived"));
    await team(HERREN, "Dragons Herren 1", true);
    await team(RIVAL, "Rivals", false);
    await game({ home: HERREN, guest: RIVAL, date: "2025-01-10", leagueId: old });

    expect(await findClubMatches({}, NOW)).toEqual({ games: [], total: 0, moreResults: false });
  });

  it("files an overridden game under its moved date and marks it rescheduled", async () => {
    const { leagueId } = await seedClub();
    // The row carries the effective (overridden) kickoff; the override row records the edit.
    const moved = await game({ home: HERREN, guest: RIVAL, date: "2026-02-07", leagueId });
    await override(moved, "kickoffDate");
    const venueOnly = await game({ home: HERREN, guest: RIVAL, date: "2026-01-10", leagueId, venueNameOverride: "Ausweichhalle" });
    await override(venueOnly, "venueId");

    const r = await findClubMatches({ dateFrom: "2026-01-01", dateTo: "2026-02-28" }, NOW);

    expect(r.games.map((g) => [g.date, g.venue, g.rescheduled])).toEqual([
      ["2026-01-10", "Ausweichhalle", false],
      ["2026-02-07", null, true],
    ]);
  });

  it("keeps a cancelled game in the list and says so", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-24", leagueId, cancelled: true });

    const r = await findClubMatches({}, NOW);

    expect(r.games[0]).toMatchObject({ cancelled: true, result: null });
  });

  it("upcoming starts at today's Berlin date, not the UTC one", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-31", leagueId });
    await game({ home: HERREN, guest: RIVAL, date: "2026-02-01", leagueId });

    // 23:30 UTC on Jan 31 is already Feb 1 in Berlin.
    const r = await findClubMatches({ status: "upcoming" }, new Date("2026-01-31T23:30:00Z"));

    expect(r.games.map((g) => g.date)).toEqual(["2026-02-01"]);
  });

  it("played games come newest first with score and result from the own team's side", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-03", leagueId, score: [80, 70] });
    await game({ home: RIVAL, guest: HERREN, date: "2026-01-10", leagueId, score: [80, 70] });
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-30", leagueId });

    const r = await findClubMatches({ status: "played" }, NOW);

    expect(r.games.map((g) => [g.date, g.score, g.result])).toEqual([
      ["2026-01-10", "80:70", "L"],
      ["2026-01-03", "80:70", "W"],
    ]);
  });

  it("filters by home or away and by part of the venue name", async () => {
    const { leagueId } = await seedClub();
    const nord = await venue(1, "Sporthalle Nord");
    const sued = await venue(2, "Halle Süd");
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-03", leagueId, venueId: nord });
    await game({ home: RIVAL, guest: HERREN, date: "2026-01-10", leagueId, venueId: sued });
    await game({ home: U16, guest: RIVAL, date: "2026-01-11", leagueId, venueId: sued });

    expect((await findClubMatches({ side: "away" }, NOW)).games.map((g) => g.date)).toEqual(["2026-01-10"]);
    expect((await findClubMatches({ venue: "süd" }, NOW)).games.map((g) => g.date)).toEqual([
      "2026-01-10",
      "2026-01-11",
    ]);
    expect((await findClubMatches({ venue: "%" }, NOW)).games).toEqual([]);
  });

  it("marks a game between two own teams as both sides without a result", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: U16, date: "2026-01-03", leagueId, score: [90, 40] });

    const [g] = (await findClubMatches({}, NOW)).games;

    expect(g).toMatchObject({ side: "both", result: null, score: "90:40" });
  });

  it("caps the rows and reports the rest", async () => {
    const { leagueId } = await seedClub();
    for (const d of ["2026-01-03", "2026-01-10", "2026-01-17"]) {
      await game({ home: HERREN, guest: RIVAL, date: d, leagueId });
    }

    const r = await findClubMatches({}, NOW, 2);

    expect(r.games.map((g) => g.date)).toEqual(["2026-01-03", "2026-01-10"]);
    expect(r).toMatchObject({ total: 3, moreResults: true });
  });

  it("returns no internal or admin-only fields", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-03", leagueId, internalNotes: "Schlüssel bei Hausmeister" });

    const [g] = (await findClubMatches({}, NOW)).games;

    expect(JSON.stringify(g)).not.toContain("Schlüssel");
    expect(Object.keys(g!).sort()).toEqual(
      ["cancelled", "date", "forfeited", "guest", "home", "id", "league", "rescheduled", "result", "score", "side", "time", "venue", "weekday"],
    );
  });
});

describe("getClubRecord", () => {
  it("counts November home wins for the club", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: RIVAL, date: "2025-11-01", leagueId, score: [80, 70] });
    await game({ home: U16, guest: RIVAL, date: "2025-11-15", leagueId, score: [60, 50] });
    await game({ home: U16, guest: RIVAL, date: "2025-11-22", leagueId, score: [40, 50] });
    await game({ home: RIVAL, guest: HERREN, date: "2025-11-08", leagueId, score: [60, 70] }); // away win
    await game({ home: HERREN, guest: RIVAL, date: "2025-12-01", leagueId, score: [99, 0] }); // December
    await game({ home: HERREN, guest: RIVAL, date: "2025-11-29", leagueId, score: [20, 0], cancelled: true });
    await game({ home: HERREN, guest: RIVAL, date: "2025-11-30", leagueId }); // not played

    const r = await getClubRecord({ side: "home", dateFrom: "2025-11-01", dateTo: "2025-11-30" }, NOW);

    expect(r).toEqual({ games: 3, wins: 2, losses: 1, pointsFor: 180, pointsAgainst: 170 });
  });

  it("scopes to one team and to the active season by default", async () => {
    const { leagueId } = await seedClub();
    const old = await league(400, "Old League", await season("2024/25", "archived"));
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-03", leagueId, score: [80, 70] });
    await game({ home: RIVAL, guest: HERREN, date: "2026-01-10", leagueId, score: [80, 75] });
    await game({ home: U16, guest: RIVAL, date: "2026-01-11", leagueId, score: [50, 40] });
    await game({ home: HERREN, guest: RIVAL, date: "2025-01-03", leagueId: old, score: [80, 70] });

    expect(await getClubRecord({ teamApiId: HERREN }, NOW)).toEqual({
      games: 2,
      wins: 1,
      losses: 1,
      pointsFor: 155,
      pointsAgainst: 150,
    });
  });

  it("counts a forfeit like the league table and skips a level placeholder score", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-03", leagueId, score: [20, 0], forfeited: true });
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-10", leagueId, score: [0, 0] });

    expect(await getClubRecord({}, NOW)).toEqual({
      games: 1,
      wins: 1,
      losses: 0,
      pointsFor: 20,
      pointsAgainst: 0,
    });
    const games = (await findClubMatches({ status: "played" }, NOW)).games;
    expect(games.map((g) => [g.date, g.result, g.forfeited])).toEqual([
      ["2026-01-10", null, false],
      ["2026-01-03", "W", true],
    ]);
  });

  it("counts a game between two own teams once per side for the club", async () => {
    const { leagueId } = await seedClub();
    await game({ home: HERREN, guest: U16, date: "2026-01-03", leagueId, score: [90, 40] });

    expect(await getClubRecord({}, NOW)).toEqual({
      games: 2,
      wins: 1,
      losses: 1,
      pointsFor: 130,
      pointsAgainst: 130,
    });
  });
});

describe("getTeamForm", () => {
  it("gives the last five results newest first and the current streak", async () => {
    const { leagueId } = await seedClub();
    const results: [string, [number, number]][] = [
      ["2025-11-01", [50, 60]], // L
      ["2025-11-08", [70, 60]], // W
      ["2025-11-15", [50, 60]], // L
      ["2025-11-22", [70, 60]], // W
      ["2025-11-29", [71, 60]], // W
      ["2025-12-06", [72, 60]], // W
    ];
    for (const [date, score] of results) await game({ home: HERREN, guest: RIVAL, date, leagueId, score });
    await game({ home: U16, guest: RIVAL, date: "2025-12-13", leagueId, score: [10, 90] });
    await game({ home: HERREN, guest: RIVAL, date: "2025-12-20", leagueId, score: [0, 20], cancelled: true });
    await game({ home: HERREN, guest: RIVAL, date: "2026-01-24", leagueId }); // upcoming

    const r = await getTeamForm(HERREN, NOW);

    expect(r.streak).toEqual({ result: "W", games: 3 });
    expect(r.last.map((g) => [g.date, g.result])).toEqual([
      ["2025-12-06", "W"],
      ["2025-11-29", "W"],
      ["2025-11-22", "W"],
      ["2025-11-15", "L"],
      ["2025-11-08", "W"],
    ]);
  });

  it("has no streak before the first result", async () => {
    await seedClub();

    expect(await getTeamForm(HERREN, NOW)).toEqual({ last: [], streak: null });
  });
});
