import { describe, expect, it, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../../types";

const mocks = vi.hoisted(() => ({
  listUnansweredQuestions: vi.fn(),
  listKnowledgeEntries: vi.fn(),
  createKnowledgeEntry: vi.fn(),
  updateKnowledgeEntry: vi.fn(),
  deleteKnowledgeEntry: vi.fn(),
  listSecretAccess: vi.fn(),
  allowed: true,
  gates: [] as unknown[][],
}));

vi.mock("../../middleware/rbac", () => ({
  requirePermission: (...args: unknown[]) => {
    mocks.gates.push(args);
    return async (c: { json: (b: unknown, s: number) => Response }, next: () => Promise<void>) =>
      mocks.allowed ? next() : c.json({ error: "Forbidden" }, 403);
  },
}));
vi.mock("../../services/assistant/chatbot-turn.service", () => ({
  listUnansweredQuestions: mocks.listUnansweredQuestions,
}));

vi.mock("../../services/assistant/knowledge.service", () => ({
  listKnowledgeEntries: mocks.listKnowledgeEntries,
  createKnowledgeEntry: mocks.createKnowledgeEntry,
  updateKnowledgeEntry: mocks.updateKnowledgeEntry,
  deleteKnowledgeEntry: mocks.deleteKnowledgeEntry,
}));

vi.mock("../../services/assistant/secret-knowledge.service", () => ({
  listSecretAccess: mocks.listSecretAccess,
}));

// --- Imports (after mocks) ---
import { assistantRoutes } from "./assistant.routes";

function request(path: string, init?: RequestInit, user: unknown = { id: "u1", name: "Ada Admin" }) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("user", user as AppEnv["Variables"]["user"]);
    await next();
  });
  app.route("/admin", assistantRoutes);
  return app.request(path, init);
}

const get = (path: string) => request(path);

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

describe("GET /admin/assistant/unanswered", () => {
  beforeEach(() => {
    mocks.listUnansweredQuestions.mockReset();
    mocks.allowed = true;
  });

  it("is gated on settings:update, the admin-only permission", () => {
    expect(mocks.gates).toContainEqual(["settings", "update"]);
  });

  it("returns the first page of 50 by default", async () => {
    const page = {
      items: [{ id: 1, question: "Wer hat den Schlüssel?", toolNames: [], locale: "de", createdAt: "2026-12-11T10:00:00.000Z" }],
      total: 1,
    };
    mocks.listUnansweredQuestions.mockResolvedValue(page);

    const res = await get("/admin/assistant/unanswered");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(page);
    expect(mocks.listUnansweredQuestions).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  });

  it("passes limit and offset through", async () => {
    mocks.listUnansweredQuestions.mockResolvedValue({ items: [], total: 0 });
    await get("/admin/assistant/unanswered?limit=10&offset=20");
    expect(mocks.listUnansweredQuestions).toHaveBeenCalledWith({ limit: 10, offset: 20 });
  });

  it("rejects an out-of-range limit with a 400", async () => {
    const res = await get("/admin/assistant/unanswered?limit=500");
    expect(res.status).toBe(400);
    expect(mocks.listUnansweredQuestions).not.toHaveBeenCalled();
  });

  it("answers 403 when the gate refuses", async () => {
    mocks.allowed = false;
    const res = await get("/admin/assistant/unanswered");
    expect(res.status).toBe(403);
    expect(mocks.listUnansweredQuestions).not.toHaveBeenCalled();
  });
});

describe("knowledge entry routes", () => {
  const ENTRY = {
    id: 3,
    title: "Ballwagen",
    body: "Im Geräteraum.",
    category: "Halle",
    audienceRoles: [],
    audienceTeamId: null,
    sensitive: false,
    validUntil: null,
    updatedBy: "Ada Admin",
    updatedAt: "2026-12-11T10:00:00.000Z",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.allowed = true;
  });

  it("gates every knowledge route on settings:update", async () => {
    mocks.allowed = false;
    const responses = await Promise.all([
      request("/admin/assistant/knowledge"),
      request("/admin/assistant/knowledge", json("POST", { title: "t", body: "b", category: "c" })),
      request("/admin/assistant/knowledge/3", json("PATCH", { title: "t" })),
      request("/admin/assistant/knowledge/3", { method: "DELETE" }),
      request("/admin/assistant/knowledge/3/access"),
    ]);
    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    expect(mocks.listSecretAccess).not.toHaveBeenCalled();
    expect(mocks.createKnowledgeEntry).not.toHaveBeenCalled();
    expect(mocks.deleteKnowledgeEntry).not.toHaveBeenCalled();
  });

  it("lists an entry's access trail", async () => {
    const trail = [{ userId: "u-kim", userName: "Kim", granted: true, createdAt: "2026-12-11T10:00:00.000Z" }];
    mocks.listSecretAccess.mockResolvedValue(trail);

    const res = await request("/admin/assistant/knowledge/3/access");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(trail);
    expect(mocks.listSecretAccess).toHaveBeenCalledWith(3);
    expect((await request("/admin/assistant/knowledge/x/access")).status).toBe(400);
  });

  it("lists the entries", async () => {
    mocks.listKnowledgeEntries.mockResolvedValue([ENTRY]);
    const res = await request("/admin/assistant/knowledge");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([ENTRY]);
  });

  it("creates an entry with the contract's defaults and the editor's name", async () => {
    mocks.createKnowledgeEntry.mockResolvedValue(ENTRY);
    const res = await request(
      "/admin/assistant/knowledge",
      json("POST", { title: "Ballwagen", body: "Im Geräteraum.", category: "Halle" }),
    );
    expect(res.status).toBe(201);
    expect(mocks.createKnowledgeEntry).toHaveBeenCalledWith(
      {
        title: "Ballwagen",
        body: "Im Geräteraum.",
        category: "Halle",
        audienceRoles: [],
        audienceTeamId: null,
        sensitive: false,
        validUntil: null,
      },
      "Ada Admin",
    );
  });

  it("rejects an unknown role with a 400", async () => {
    const res = await request(
      "/admin/assistant/knowledge",
      json("POST", { title: "t", body: "b", category: "c", audienceRoles: ["member"] }),
    );
    expect(res.status).toBe(400);
    expect(mocks.createKnowledgeEntry).not.toHaveBeenCalled();
  });

  it("patches an entry and falls back to the user id without a name", async () => {
    mocks.updateKnowledgeEntry.mockResolvedValue(ENTRY);
    const res = await request(
      "/admin/assistant/knowledge/3",
      json("PATCH", { sensitive: true }),
      { id: "u9", name: " " },
    );
    expect(res.status).toBe(200);
    expect(mocks.updateKnowledgeEntry).toHaveBeenCalledWith(3, { sensitive: true }, "u9");
  });

  it("answers 404 for a missing entry", async () => {
    mocks.updateKnowledgeEntry.mockResolvedValue(null);
    mocks.deleteKnowledgeEntry.mockResolvedValue(false);
    const patch = await request("/admin/assistant/knowledge/9", json("PATCH", { title: "t" }));
    const del = await request("/admin/assistant/knowledge/9", { method: "DELETE" });
    expect([patch.status, del.status]).toEqual([404, 404]);
  });

  it("deletes an entry", async () => {
    mocks.deleteKnowledgeEntry.mockResolvedValue(true);
    const res = await request("/admin/assistant/knowledge/3", { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(mocks.deleteKnowledgeEntry).toHaveBeenCalledWith(3);
  });
});
