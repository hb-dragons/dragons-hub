import { describe, expect, it, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../../types";

const mocks = vi.hoisted(() => ({
  listUnansweredQuestions: vi.fn(),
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

// --- Imports (after mocks) ---
import { assistantRoutes } from "./assistant.routes";

function get(path: string) {
  const app = new Hono<AppEnv>();
  app.route("/admin", assistantRoutes);
  return app.request(path);
}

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
