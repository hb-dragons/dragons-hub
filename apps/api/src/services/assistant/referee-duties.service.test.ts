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
import { getRefereeDuties } from "./referee-duties.service";
import { getVisibleRefereeGames } from "../referee/referee-game-visibility.service";
import { invalidateActiveSeasonCache } from "../admin/season.service";
import { refereeGames, referees } from "@dragons/db/schema";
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

const ME = 9001;
const OTHER = 9002;
const NOW = new Date("2026-01-20T12:00:00Z");

async function seedReferee(apiId = ME): Promise<number> {
  const [row] = await ctx.db
    .insert(referees)
    .values({
      apiId,
      firstName: "Max",
      lastName: "Muster",
      allowAllHomeGames: true,
      allowAwayGames: false,
      isOwnClub: true,
    })
    .returning({ id: referees.id });
  return row!.id;
}

type GameSeed = Partial<typeof refereeGames.$inferInsert> & { apiMatchId: number };

async function seedGame(seed: GameSeed): Promise<void> {
  await ctx.db.insert(refereeGames).values({
    matchNo: seed.apiMatchId,
    kickoffDate: "2026-01-24",
    kickoffTime: "14:00:00",
    homeTeamName: "Dragons 1",
    guestTeamName: "Titans 1",
    leagueName: "Kreisliga Nord",
    venueName: "Sporthalle Nord",
    venueCity: "Musterstadt",
    sr1OurClub: true,
    sr2OurClub: true,
    sr1Status: "open",
    sr2Status: "open",
    isHomeGame: true,
    ...seed,
  });
}

const assignedToMe = { sr1Status: "assigned", sr1RefereeApiId: ME, sr1Name: "Max Muster" } as const;
const fullyStaffed = {
  sr1Status: "assigned",
  sr1RefereeApiId: OTHER,
  sr2Status: "assigned",
  sr2RefereeApiId: OTHER + 1,
} as const;

describe("getRefereeDuties", () => {
  it("lists the referee's own upcoming games with date, game and venue", async () => {
    const refereeId = await seedReferee();
    await seedGame({ apiMatchId: 1, ...assignedToMe, kickoffDate: "2026-01-31", kickoffTime: "18:30:00" });
    await seedGame({ apiMatchId: 2, ...assignedToMe, kickoffDate: "2026-01-10" }); // past
    await seedGame({ apiMatchId: 3, ...fullyStaffed }); // someone else's

    const r = await getRefereeDuties(refereeId, NOW);

    expect(r.myGames).toEqual([
      {
        date: "2026-01-31",
        weekday: "saturday",
        time: "18:30",
        home: "Dragons 1",
        guest: "Titans 1",
        league: "Kreisliga Nord",
        venue: "Sporthalle Nord, Musterstadt",
        slot: "SR1",
      },
    ]);
  });

  it("lists open slots exactly as the referee hub shows them", async () => {
    const refereeId = await seedReferee();
    await seedGame({ apiMatchId: 1, homeTeamName: "Open both" });
    await seedGame({ apiMatchId: 2, homeTeamName: "Open SR2", sr1Status: "assigned", sr1RefereeApiId: OTHER });
    await seedGame({ apiMatchId: 3, homeTeamName: "Mine", ...assignedToMe }); // not an open slot for me
    await seedGame({ apiMatchId: 4, homeTeamName: "Staffed", ...fullyStaffed });
    await seedGame({ apiMatchId: 5, homeTeamName: "Away", isHomeGame: false, isGuestGame: true }); // not allowed
    await seedGame({ apiMatchId: 6, homeTeamName: "Past", kickoffDate: "2026-01-19" });

    const r = await getRefereeDuties(refereeId, NOW);
    const hub = await getVisibleRefereeGames(refereeId, {
      limit: 100,
      offset: 0,
      dateFrom: "2026-01-20",
    });

    // What the hub offers this referee to take: its open games minus their own.
    const hubOffers = hub.items
      .filter((g) => g.mySlot === null)
      .map((g) => [g.homeTeamName, g.claimableSlots]);
    expect(hubOffers).toEqual([
      ["Open both", [1, 2]],
      ["Open SR2", [2]],
    ]);
    expect(r.openSlots.map((g) => [g.home, g.slots])).toEqual([
      ["Open both", ["SR1", "SR2"]],
      ["Open SR2", ["SR2"]],
    ]);
  });

  it("leaves out a withdrawn assignment", async () => {
    const refereeId = await seedReferee();
    await seedGame({ apiMatchId: 1, ...assignedToMe, removedAt: new Date("2026-01-18T10:00:00Z") });
    await seedGame({ apiMatchId: 2, removedAt: new Date("2026-01-18T10:00:00Z") });

    expect(await getRefereeDuties(refereeId, NOW)).toEqual({
      myGames: [],
      openSlots: [],
      moreOpenSlots: false,
    });
  });

  it("starts at today's Berlin date", async () => {
    const refereeId = await seedReferee();
    await seedGame({ apiMatchId: 1, ...assignedToMe, kickoffDate: "2026-01-31" });
    await seedGame({ apiMatchId: 2, ...assignedToMe, kickoffDate: "2026-02-01" });

    // 23:30 UTC on Jan 31 is already Feb 1 in Berlin.
    const r = await getRefereeDuties(refereeId, new Date("2026-01-31T23:30:00Z"));

    expect(r.myGames.map((g) => g.date)).toEqual(["2026-02-01"]);
  });

  it("caps the open slots and says so", async () => {
    const refereeId = await seedReferee();
    for (let i = 1; i <= 4; i++) await seedGame({ apiMatchId: i });

    const r = await getRefereeDuties(refereeId, NOW, { openLimit: 3, hubWindow: 200 });

    expect(r.openSlots).toHaveLength(3);
    expect(r.moreOpenSlots).toBe(true);
  });

  it("keeps the referee's own games when open games fill the read window", async () => {
    const refereeId = await seedReferee();
    for (let i = 1; i <= 3; i++) await seedGame({ apiMatchId: i, kickoffDate: "2026-01-24" });
    await seedGame({ apiMatchId: 9, ...assignedToMe, kickoffDate: "2026-03-01" });

    const r = await getRefereeDuties(refereeId, NOW, { openLimit: 15, hubWindow: 2 });

    expect(r.myGames.map((g) => g.date)).toEqual(["2026-03-01"]);
  });

  it("is empty for an unknown referee id", async () => {
    expect(await getRefereeDuties(4242, NOW)).toEqual({ myGames: [], openSlots: [], moreOpenSlots: false });
  });

  it("says there is more when the hub has open games past its read window", async () => {
    const refereeId = await seedReferee();
    for (let i = 1; i <= 3; i++) await seedGame({ apiMatchId: i });

    const r = await getRefereeDuties(refereeId, NOW, { openLimit: 15, hubWindow: 2 });

    expect(r.openSlots).toHaveLength(2);
    expect(r.moreOpenSlots).toBe(true);
  });
});
