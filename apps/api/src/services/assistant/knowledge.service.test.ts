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
import {
  createKnowledgeEntry,
  deleteKnowledgeEntry,
  knowledgeForReader,
  listKnowledgeEntries,
  updateKnowledgeEntry,
} from "./knowledge.service";
import { knowledgeEntryBodySchema } from "@dragons/contracts";
import type { KnowledgeEntryBody } from "@dragons/contracts";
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

async function team(permanentId: number, own = true): Promise<number> {
  const r = await ctx.client.query<{ id: number }>(
    `INSERT INTO teams (api_team_permanent_id, season_team_id, team_competition_id, name, club_id, is_own_club)
     VALUES ($1, 1, 1, $2, 100, $3) RETURNING id`,
    [permanentId, `Team ${permanentId}`, own],
  );
  return r.rows[0]!.id;
}

const entry = (body: KnowledgeEntryBody) =>
  createKnowledgeEntry(knowledgeEntryBodySchema.parse(body), "Ada Admin");

const TODAY = "2026-01-20";
const member = { roles: [], teamIds: [] };

describe("knowledge entry CRUD", () => {
  it("creates, lists, updates and deletes an entry", async () => {
    const U14 = await team(14);
    const created = await entry({
      title: "Ballwagen",
      body: "Im **Geräteraum** links.",
      category: "Halle",
      audienceRoles: ["coach"],
      audienceTeamId: U14,
      validUntil: "2026-06-30",
    });

    expect(created).toEqual({
      id: expect.any(Number),
      title: "Ballwagen",
      body: "Im **Geräteraum** links.",
      category: "Halle",
      audienceRoles: ["coach"],
      audienceTeamId: U14,
      sensitive: false,
      validUntil: "2026-06-30",
      updatedBy: "Ada Admin",
      updatedAt: expect.any(String),
    });

    const updated = await updateKnowledgeEntry(created.id, { title: "Ballwagen U14" }, "Bo Admin");
    expect(updated).toMatchObject({ title: "Ballwagen U14", audienceRoles: ["coach"], updatedBy: "Bo Admin" });
    expect(await listKnowledgeEntries()).toEqual([updated]);

    expect(await deleteKnowledgeEntry(created.id)).toBe(true);
    expect(await listKnowledgeEntries()).toEqual([]);
  });

  it("returns null or false for a missing entry", async () => {
    expect(await updateKnowledgeEntry(999, { title: "x" }, "A")).toBeNull();
    expect(await deleteKnowledgeEntry(999)).toBe(false);
  });

  it("refuses a team that is not one of the club's", async () => {
    const foreign = await team(99, false);
    await expect(entry({ title: "t", body: "b", category: "c", audienceTeamId: foreign })).rejects.toMatchObject({
      code: "UNKNOWN_AUDIENCE_TEAM",
      status: 400,
    });
    await expect(entry({ title: "t", body: "b", category: "c", audienceTeamId: 12345 })).rejects.toMatchObject({
      code: "UNKNOWN_AUDIENCE_TEAM",
    });
    const ok = await entry({ title: "t", body: "b", category: "c" });
    await expect(updateKnowledgeEntry(ok.id, { audienceTeamId: foreign }, "A")).rejects.toMatchObject({
      code: "UNKNOWN_AUDIENCE_TEAM",
    });
  });

  it("lists by category, then title", async () => {
    await entry({ title: "B", body: "b", category: "Halle" });
    await entry({ title: "A", body: "b", category: "Halle" });
    await entry({ title: "C", body: "b", category: "Allgemein" });

    expect((await listKnowledgeEntries()).map((e) => e.title)).toEqual(["C", "A", "B"]);
  });
});

describe("knowledgeForReader", () => {
  let U14 = 0;
  let HERREN = 0;

  async function seedAudiences() {
    U14 = await team(14);
    HERREN = await team(1);
    await entry({ title: "Hallenregeln", body: "Hallenschuhe pflicht.", category: "Halle" });
    await entry({ title: "Trainerschlüssel", body: "Beim Hausmeister.", category: "Halle", audienceRoles: ["coach"] });
    await entry({ title: "U14 Elternabend", body: "Am Freitag.", category: "Team", audienceTeamId: U14 });
    await entry({
      title: "U14 Trainerinfo",
      body: "Nur Trainer der U14.",
      category: "Team",
      audienceRoles: ["coach"],
      audienceTeamId: U14,
    });
    await entry({ title: "Alt", body: "Abgelaufen.", category: "Halle", validUntil: "2026-01-19" });
    await entry({ title: "Heute noch", body: "Gilt bis heute.", category: "Halle", validUntil: TODAY });
    await entry({ title: "Schrank-PIN", body: "4711", category: "Halle", sensitive: true });
  }

  const titles = async (reader: Parameters<typeof knowledgeForReader>[0]) =>
    (await knowledgeForReader(reader, TODAY)).map((e) => e.title).sort();

  it("gives a plain member only the entries for every member, unexpired and not sensitive", async () => {
    await seedAudiences();

    expect(await titles(member)).toEqual(["Hallenregeln", "Heute noch"]);
  });

  it("adds the coach entries for a coach, and the team ones only on that team", async () => {
    await seedAudiences();

    expect(await titles({ roles: ["coach"], teamIds: [HERREN] })).toEqual([
      "Hallenregeln",
      "Heute noch",
      "Trainerschlüssel",
    ]);
    expect(await titles({ roles: ["coach"], teamIds: [U14] })).toEqual([
      "Hallenregeln",
      "Heute noch",
      "Trainerschlüssel",
      "U14 Elternabend",
      "U14 Trainerinfo",
    ]);
  });

  it("needs both the role and the team when an entry names both", async () => {
    await seedAudiences();

    expect(await titles({ roles: ["teamManager"], teamIds: [U14] })).toEqual([
      "Hallenregeln",
      "Heute noch",
      "U14 Elternabend",
    ]);
  });

  it("lets an admin read every entry that may reach a prompt", async () => {
    await seedAudiences();

    for (const role of ["admin", "superadmin"] as const) {
      expect(await titles({ roles: [role], teamIds: [] })).toEqual([
        "Hallenregeln",
        "Heute noch",
        "Trainerschlüssel",
        "U14 Elternabend",
        "U14 Trainerinfo",
      ]);
    }
  });

  it("marks only an entry with neither roles nor team as for everyone", async () => {
    await seedAudiences();

    const admin = await knowledgeForReader({ roles: ["admin"], teamIds: [] }, TODAY);
    expect(admin.filter((e) => e.forEveryone).map((e) => e.title).sort()).toEqual(["Hallenregeln", "Heute noch"]);
  });

  it("returns title, category and body only", async () => {
    await entry({ title: "Hallenregeln", body: "Hallenschuhe pflicht.", category: "Halle" });

    expect(await knowledgeForReader(member, TODAY)).toEqual([
      { title: "Hallenregeln", category: "Halle", body: "Hallenschuhe pflicht.", forEveryone: true },
    ]);
  });
});
