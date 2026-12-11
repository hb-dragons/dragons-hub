import { describe, expect, it, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";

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
  canReadSecrets,
  listSecretAccess,
  readSecretEntry,
  sensitiveTitlesFor,
} from "./secret-knowledge.service";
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

const TODAY = "2026-01-20";
const PIN = "4711-Schrank";

async function one(sql: string, params: unknown[]): Promise<number> {
  const r = await ctx.client.query<{ id: number }>(`${sql} RETURNING id`, params);
  return r.rows[0]!.id;
}

const team = (permanentId: number) =>
  one(
    `INSERT INTO teams (api_team_permanent_id, season_team_id, team_competition_id, name, club_id, is_own_club)
     VALUES ($1, 1, 1, 'T', 100, true)`,
    [permanentId],
  );

const secret = (
  title: string,
  body: string,
  o: { roles?: string[]; team?: number; sensitive?: boolean; until?: string } = {},
) =>
  one(
    `INSERT INTO knowledge_entries (title, body, category, audience_roles, audience_team_id, sensitive, valid_until)
     VALUES ($1, $2, 'Halle', $3, $4, $5, $6)`,
    [title, body, o.roles ?? [], o.team ?? null, o.sensitive ?? true, o.until ?? null],
  );

async function auditRows() {
  const r = await ctx.client.query<{ entry_id: number; user_id: string; user_name: string | null; granted: boolean }>(
    `SELECT entry_id, user_id, user_name, granted FROM knowledge_access_log ORDER BY id`,
  );
  return r.rows;
}

const COACH = { roles: ["coach" as const], teamIds: [] };
const MEMBER = { roles: [], teamIds: [] };
const KIM = { userId: "u-kim", userName: "Kim Coach" };

describe("canReadSecrets", () => {
  it("admits coach, teamManager, admin and superadmin only", () => {
    expect(canReadSecrets(["coach"])).toBe(true);
    expect(canReadSecrets(["teamManager"])).toBe(true);
    expect(canReadSecrets(["admin"])).toBe(true);
    expect(canReadSecrets(["superadmin"])).toBe(true);
    expect(canReadSecrets([])).toBe(false);
    expect(canReadSecrets(["refereeAdmin", "venueManager"])).toBe(false);
  });
});

describe("sensitiveTitlesFor", () => {
  it("lists the titles of the sensitive entries a reader may open, never their values", async () => {
    const id = await secret("Schrank-PIN", PIN);
    await secret("Ballwagen", "Geräteraum", { sensitive: false });
    await secret("Alter Code", "0000", { until: "2026-01-19" });

    const titles = await sensitiveTitlesFor(COACH, TODAY);

    expect(titles).toEqual([{ id, title: "Schrank-PIN", category: "Halle" }]);
    expect(JSON.stringify(titles)).not.toContain(PIN);
  });

  it("gives a member without a secret-reading role nothing, even for an all-members entry", async () => {
    await secret("Schrank-PIN", PIN);

    expect(await sensitiveTitlesFor(MEMBER, TODAY)).toEqual([]);
    expect(await sensitiveTitlesFor({ roles: ["venueManager"], teamIds: [] }, TODAY)).toEqual([]);
  });

  it("applies the entry's audience on top of the role", async () => {
    const u14 = await team(14);
    await secret("U14 Hallencode", "1234", { team: u14 });
    await secret("Manager-Code", "5678", { roles: ["teamManager"] });

    expect(await sensitiveTitlesFor(COACH, TODAY)).toEqual([]);
    expect((await sensitiveTitlesFor({ roles: ["coach"], teamIds: [u14] }, TODAY)).map((t) => t.title)).toEqual([
      "U14 Hallencode",
    ]);
  });
});

describe("readSecretEntry", () => {
  afterEach(() => vi.restoreAllMocks());

  it("gives a coach the value and writes a granted audit row", async () => {
    const id = await secret("Schrank-PIN", PIN);

    expect(await readSecretEntry(COACH, id, KIM, TODAY)).toEqual({ title: "Schrank-PIN", value: PIN });
    expect(await auditRows()).toEqual([{ entry_id: id, user_id: "u-kim", user_name: "Kim Coach", granted: true }]);
  });

  it("rejects an entry outside the reader's audience and audits the denial", async () => {
    const id = await secret("Manager-Code", "5678", { roles: ["teamManager"] });

    await expect(readSecretEntry(COACH, id, KIM, TODAY)).rejects.toThrow(/not available/);
    expect(await auditRows()).toEqual([{ entry_id: id, user_id: "u-kim", user_name: "Kim Coach", granted: false }]);
  });

  it("rejects a member without the role, an unknown id, an expired and a non-sensitive entry", async () => {
    const pin = await secret("Schrank-PIN", PIN);
    const expired = await secret("Alt", "0000", { until: "2026-01-19" });
    const open = await secret("Ballwagen", "Geräteraum", { sensitive: false });

    for (const [reader, id] of [
      [MEMBER, pin],
      [COACH, 9999],
      [COACH, expired],
      [COACH, open],
    ] as const) {
      await expect(readSecretEntry(reader, id, KIM, TODAY)).rejects.toThrow(/not available/);
    }
    expect((await auditRows()).map((r) => [r.entry_id, r.granted])).toEqual([
      [pin, false],
      [9999, false],
      [expired, false],
      [open, false],
    ]);
  });

  it("writes the value to no log line and to no audit column", async () => {
    const id = await secret("Schrank-PIN", PIN);
    const { logger } = await import("../../config/logger");
    const lines: string[] = [];
    for (const level of ["trace", "debug", "info", "warn", "error", "fatal"] as const) {
      vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
        lines.push(JSON.stringify(args));
      });
    }
    const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    });

    await readSecretEntry(COACH, id, KIM, TODAY);
    await readSecretEntry(MEMBER, id, KIM, TODAY).catch(() => undefined);
    out.mockRestore();

    expect(lines.join("\n")).not.toContain(PIN);
    const r = await ctx.client.query(`SELECT * FROM knowledge_access_log`);
    expect(JSON.stringify(r.rows)).not.toContain(PIN);
  });
});

describe("listSecretAccess", () => {
  it("lists an entry's reads newest first", async () => {
    const id = await secret("Schrank-PIN", PIN);
    const other = await secret("Anderer", "x");
    await readSecretEntry(COACH, id, KIM, TODAY);
    await readSecretEntry(MEMBER, id, { userId: "u-mia", userName: null }, TODAY).catch(() => undefined);
    await readSecretEntry(COACH, other, KIM, TODAY);

    const rows = await listSecretAccess(id);

    expect(rows.map((r) => [r.userName ?? r.userId, r.granted])).toEqual([
      ["u-mia", false],
      ["Kim Coach", true],
    ]);
    expect(rows[0]).toEqual({ userId: "u-mia", userName: null, granted: false, createdAt: expect.any(String) });
  });
});
