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
  recordChatbotTurn,
  listUnansweredQuestions,
  cleanupOldChatbotTurns,
} from "./chatbot-turn.service";
import { setupTestDb, resetTestDb, closeTestDb, type TestDbContext } from "../../test/setup-test-db";

const DAY_MS = 24 * 60 * 60 * 1000;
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

async function seed(question: string, opts: { unanswered?: boolean; daysAgo?: number } = {}) {
  await ctx.client.query(
    `INSERT INTO chatbot_turns (question, unanswered, created_at) VALUES ($1, $2, $3)`,
    [question, opts.unanswered ?? true, new Date(Date.now() - (opts.daysAgo ?? 0) * DAY_MS)],
  );
}

async function allRows() {
  const r = await ctx.client.query<Record<string, unknown>>(`SELECT * FROM chatbot_turns ORDER BY id`);
  return r.rows;
}

describe("recordChatbotTurn", () => {
  it("writes one row with question, tool names, flag and locale, and nothing about the user", async () => {
    await recordChatbotTurn({
      question: "Wo ist die Halle der U16?",
      toolNames: ["list_matches", "get_dashboard"],
      unanswered: true,
      locale: "de",
    });

    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      question: "Wo ist die Halle der U16?",
      tool_names: ["list_matches", "get_dashboard"],
      unanswered: true,
      locale: "de",
    });
    expect(Object.keys(rows[0]!).sort()).toEqual(
      ["created_at", "id", "locale", "question", "tool_names", "unanswered"],
    );
  });

  it("stores a missing locale as null", async () => {
    await recordChatbotTurn({ question: "Hi", toolNames: [], unanswered: false });
    expect((await allRows())[0]).toMatchObject({ locale: null, tool_names: [], unanswered: false });
  });
});

describe("listUnansweredQuestions", () => {
  it("lists only unanswered turns, newest first, with the total", async () => {
    await seed("oldest", { daysAgo: 3 });
    await seed("answered", { unanswered: false, daysAgo: 2 });
    await seed("middle", { daysAgo: 2 });
    await seed("newest", { daysAgo: 0 });

    const result = await listUnansweredQuestions({ limit: 50, offset: 0 });

    expect(result.total).toBe(3);
    expect(result.items.map((i) => i.question)).toEqual(["newest", "middle", "oldest"]);
    expect(result.items[0]).toMatchObject({ toolNames: [], locale: null });
    expect(new Date(result.items[0]!.createdAt).toISOString()).toBe(result.items[0]!.createdAt);
  });

  it("pages with limit and offset while the total stays the full count", async () => {
    for (const [i, q] of ["a", "b", "c"].entries()) await seed(q, { daysAgo: 3 - i });

    const page = await listUnansweredQuestions({ limit: 1, offset: 1 });

    expect(page.items.map((i) => i.question)).toEqual(["b"]);
    expect(page.total).toBe(3);
  });

  it("answers an empty list when nothing is unanswered", async () => {
    await seed("fine", { unanswered: false });
    expect(await listUnansweredQuestions({ limit: 50, offset: 0 })).toEqual({ items: [], total: 0 });
  });
});

describe("cleanupOldChatbotTurns", () => {
  it("deletes answered and unanswered turns past the default 90 days, sparing the rest", async () => {
    await seed("old-unanswered", { daysAgo: 120 });
    await seed("old-answered", { unanswered: false, daysAgo: 91 });
    await seed("keep", { daysAgo: 89 });

    expect(await cleanupOldChatbotTurns()).toBe(2);
    expect((await allRows()).map((r) => r.question)).toEqual(["keep"]);
  });

  it("honours a custom retention window", async () => {
    await seed("beyond", { daysAgo: 40 });
    await seed("within", { daysAgo: 20 });

    expect(await cleanupOldChatbotTurns(30)).toBe(1);
    expect((await allRows()).map((r) => r.question)).toEqual(["within"]);
  });
});
