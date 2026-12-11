import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../../types";
import type * as BroadcastPublisher from "../../services/broadcast/publisher";
import type * as ConfigEnv from "../../config/env";

const dbHolder = vi.hoisted(() => ({ ref: null as unknown }));
const mocks = vi.hoisted(() => ({
  publishBroadcastForDevice: vi.fn(),
}));

// "d1" stands in for the single configured scoreboard panel; the routes reject
// any other deviceId (see the "unknown device" cases below).
vi.mock("../../config/env", async () => {
  const actual = await vi.importActual<typeof ConfigEnv>("../../config/env");
  return {
    env: new Proxy(actual.env, {
      get(target, prop) {
        if (prop === "SCOREBOARD_DEVICE_ID") return "d1";
        return Reflect.get(target, prop);
      },
    }),
  };
});

vi.mock("../../config/database", () => ({
  getDb: () => (new Proxy(
    {},
    {
      get: (_t, prop) =>
        (dbHolder.ref as Record<string | symbol, unknown>)[prop],
    },
  )),
}));

vi.mock("../../middleware/rbac", () => ({
  requireAnyRole: () => async (_c: unknown, next: () => Promise<void>) => {
    await next();
  },
}));

vi.mock("../../services/broadcast/publisher", async () => {
  const actual = await vi.importActual<typeof BroadcastPublisher>(
    "../../services/broadcast/publisher",
  );
  return {
    ...actual,
    publishBroadcastForDevice: (...a: unknown[]) =>
      mocks.publishBroadcastForDevice(...a),
  };
});

import {
  setupTestDb,
  resetTestDb,
  closeTestDb,
} from "../../test/setup-test-db";
import type { TestDbContext } from "../../test/setup-test-db";
import {
  broadcastConfigs,
  leagues,
  matches,
  seasons,
  teams,
} from "@dragons/db/schema";
import { todayInClubZone } from "@dragons/shared";
import { adminBroadcastRoutes } from "./broadcast.routes";
import { errorHandler } from "../../middleware/error";

let ctx: TestDbContext;
let activeSeasonId: number;

beforeAll(async () => {
  ctx = await setupTestDb();
  dbHolder.ref = ctx.db;
});
beforeEach(async () => {
  await resetTestDb(ctx);
  const [season] = await ctx.db
    .insert(seasons)
    .values({ name: "2025/26", status: "active" })
    .returning();
  activeSeasonId = season!.id;
  mocks.publishBroadcastForDevice.mockReset();
  mocks.publishBroadcastForDevice.mockResolvedValue(undefined);
});
afterAll(async () => {
  await closeTestDb(ctx);
});

// errorHandler is what turns a BroadcastError into its status now that the
// route no longer catches it. app.ts registers it globally, so wiring it here
// keeps the test app faithful to production.
function app() {
  return new Hono<AppEnv>()
    .onError(errorHandler)
    .route("/admin/broadcast", adminBroadcastRoutes);
}

async function seedMatch(): Promise<{ matchId: number }> {
  await ctx.db.insert(leagues).values({
    id: 100,
    apiLigaId: 100,
    ligaNr: 1,
    name: "Liga",
    seasonId: 2026,
    seasonName: "2025/26",
    seasonRefId: activeSeasonId,
  });
  await ctx.db.insert(teams).values([
    {
      apiTeamPermanentId: 1,
      seasonTeamId: 1,
      teamCompetitionId: 1,
      name: "Dragons",
      nameShort: "Dragons",
      clubId: 42,
      isOwnClub: true,
    },
    {
      apiTeamPermanentId: 2,
      seasonTeamId: 2,
      teamCompetitionId: 2,
      name: "Visitors",
      nameShort: "Visitors",
      clubId: 99,
      isOwnClub: false,
    },
  ]);
  const [m] = await ctx.db
    .insert(matches)
    .values({
      apiMatchId: 1,
      matchNo: 1,
      matchDay: 1,
      // Club day, matching the picker's scope=today filter — a UTC slice would
      // seed yesterday's fixture between club midnight and UTC midnight.
      kickoffDate: todayInClubZone(),
      kickoffTime: "19:30:00",
      leagueId: 100,
      homeTeamApiId: 1,
      guestTeamApiId: 2,
    })
    .returning({ id: matches.id });
  return { matchId: m!.id };
}

describe("GET /admin/broadcast/config", () => {
  it("returns 400 without deviceId", async () => {
    const res = await app().request("/admin/broadcast/config");
    expect(res.status).toBe(400);
  });

  it("returns null config for the configured device before it is bound", async () => {
    const res = await app().request("/admin/broadcast/config?deviceId=d1");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { config: unknown };
    expect(body.config).toBeNull();
  });

  it("404s a deviceId that is not the configured panel", async () => {
    const res = await app().request("/admin/broadcast/config?deviceId=other");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "UNKNOWN_DEVICE" });
  });

  it("returns the config row when present", async () => {
    const { matchId } = await seedMatch();
    await ctx.db.insert(broadcastConfigs).values({ deviceId: "d1", matchId });
    const res = await app().request("/admin/broadcast/config?deviceId=d1");
    const body = (await res.json()) as {
      config: { deviceId: string };
      match: unknown;
    };
    expect(body.config.deviceId).toBe("d1");
    expect(body.match).not.toBeNull();
  });
});

describe("PUT /admin/broadcast/config", () => {
  it("upserts and triggers a publish", async () => {
    const { matchId } = await seedMatch();
    const res = await app().request("/admin/broadcast/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "d1",
        matchId,
        homeAbbr: "DRA",
        guestAbbr: "VIS",
      }),
    });
    expect(res.status).toBe(200);
    expect(mocks.publishBroadcastForDevice).toHaveBeenCalledWith("d1");
  });

  it("rejects invalid body", async () => {
    const res = await app().request("/admin/broadcast/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("404s an arbitrary deviceId and writes no config row", async () => {
    const res = await app().request("/admin/broadcast/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "attacker-device" }),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "UNKNOWN_DEVICE" });
    // The upsert used to happily create a row for any id the admin UI sent.
    const rows = await ctx.db.select().from(broadcastConfigs);
    expect(rows).toHaveLength(0);
    expect(mocks.publishBroadcastForDevice).not.toHaveBeenCalled();
  });
});

describe("POST /admin/broadcast/start", () => {
  it("400 if no matchId bound", async () => {
    await ctx.db.insert(broadcastConfigs).values({ deviceId: "d1" });
    const res = await app().request("/admin/broadcast/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "d1" }),
    });
    expect(res.status).toBe(400);
  });

  it("flips isLive=true and publishes", async () => {
    const { matchId } = await seedMatch();
    await ctx.db.insert(broadcastConfigs).values({ deviceId: "d1", matchId });
    const res = await app().request("/admin/broadcast/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "d1" }),
    });
    expect(res.status).toBe(200);
    const [row] = await ctx.db.select().from(broadcastConfigs);
    expect(row!.isLive).toBe(true);
    expect(mocks.publishBroadcastForDevice).toHaveBeenCalledWith("d1");
  });

  it("404s an arbitrary deviceId without publishing", async () => {
    const res = await app().request("/admin/broadcast/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "attacker-device" }),
    });
    expect(res.status).toBe(404);
    expect(mocks.publishBroadcastForDevice).not.toHaveBeenCalled();
  });
});

describe("POST /admin/broadcast/stop", () => {
  it("flips isLive=false and publishes", async () => {
    const { matchId } = await seedMatch();
    await ctx.db.insert(broadcastConfigs).values({
      deviceId: "d1",
      matchId,
      isLive: true,
    });
    const res = await app().request("/admin/broadcast/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "d1" }),
    });
    expect(res.status).toBe(200);
    const [row] = await ctx.db.select().from(broadcastConfigs);
    expect(row!.isLive).toBe(false);
    expect(mocks.publishBroadcastForDevice).toHaveBeenCalledWith("d1");
  });

  it("404s an arbitrary deviceId without publishing", async () => {
    const res = await app().request("/admin/broadcast/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "attacker-device" }),
    });
    expect(res.status).toBe(404);
    expect(mocks.publishBroadcastForDevice).not.toHaveBeenCalled();
  });
});

describe("GET /admin/broadcast/matches", () => {
  it("returns own-club matches scheduled today by default", async () => {
    await ctx.db.insert(leagues).values({
      id: 100,
      apiLigaId: 100,
      ligaNr: 1,
      name: "Liga",
      seasonId: 2026,
      seasonName: "2025/26",
      seasonRefId: activeSeasonId,
    });
    await ctx.db.insert(teams).values([
      {
        apiTeamPermanentId: 1,
        seasonTeamId: 1,
        teamCompetitionId: 1,
        name: "Dragons",
        nameShort: "Dragons",
        clubId: 42,
        isOwnClub: true,
      },
      {
        apiTeamPermanentId: 2,
        seasonTeamId: 2,
        teamCompetitionId: 2,
        name: "Visitors",
        nameShort: "Visitors",
        clubId: 99,
        isOwnClub: false,
      },
      {
        apiTeamPermanentId: 3,
        seasonTeamId: 3,
        teamCompetitionId: 3,
        name: "Other A",
        nameShort: "OtherA",
        clubId: 80,
        isOwnClub: false,
      },
      {
        apiTeamPermanentId: 4,
        seasonTeamId: 4,
        teamCompetitionId: 4,
        name: "Other B",
        nameShort: "OtherB",
        clubId: 81,
        isOwnClub: false,
      },
    ]);
    const today = todayInClubZone();
    await ctx.db.insert(matches).values([
      {
        apiMatchId: 10,
        matchNo: 1,
        matchDay: 1,
        kickoffDate: today,
        kickoffTime: "19:30:00",
        leagueId: 100,
        homeTeamApiId: 1,
        guestTeamApiId: 2,
      },
      {
        apiMatchId: 11,
        matchNo: 2,
        matchDay: 1,
        kickoffDate: today,
        kickoffTime: "21:00:00",
        leagueId: 100,
        homeTeamApiId: 3,
        guestTeamApiId: 4, // own-club not involved
      },
    ]);
    const res = await app().request("/admin/broadcast/matches?scope=today");
    const body = (await res.json()) as { matches: Array<{ id: number }> };
    expect(body.matches).toHaveLength(1);
  });

  it("scope=all with q filters by team name", async () => {
    await ctx.db.insert(leagues).values({
      id: 100,
      apiLigaId: 100,
      ligaNr: 1,
      name: "Liga",
      seasonId: 2026,
      seasonName: "2025/26",
      seasonRefId: activeSeasonId,
    });
    await ctx.db.insert(teams).values([
      {
        apiTeamPermanentId: 1,
        seasonTeamId: 1,
        teamCompetitionId: 1,
        name: "Dragons",
        nameShort: "Dragons",
        clubId: 42,
        isOwnClub: true,
      },
      {
        apiTeamPermanentId: 2,
        seasonTeamId: 2,
        teamCompetitionId: 2,
        name: "Visitors X",
        nameShort: "VisX",
        clubId: 99,
        isOwnClub: false,
      },
    ]);
    await ctx.db.insert(matches).values({
      apiMatchId: 12,
      matchNo: 3,
      matchDay: 2,
      // The search lists upcoming games only, so this must lie in the future.
      kickoffDate: "2099-06-15",
      kickoffTime: "20:00:00",
      leagueId: 100,
      homeTeamApiId: 1,
      guestTeamApiId: 2,
    });
    const res = await app().request(
      "/admin/broadcast/matches?scope=all&q=Visitors",
    );
    const body = (await res.json()) as { matches: Array<{ id: number }> };
    expect(body.matches).toHaveLength(1);
  });
});
