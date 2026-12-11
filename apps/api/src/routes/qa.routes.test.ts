import { describe, expect, it, vi, beforeEach } from "vitest";
import { Hono } from "hono";

const mocks = vi.hoisted(() => ({
  streamClubQaChat: vi.fn(),
  enabled: true,
  user: { id: "u1", name: "Kim Coach", role: "coach", personId: 7 },
}));
vi.mock("../middleware/rbac", () => ({
  requireAuth: async (c: { set: (k: string, v: unknown) => void }, next: () => Promise<void>) => {
    c.set("user", mocks.user);
    return next();
  },
}));
vi.mock("../middleware/rate-limit", () => ({ rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock("../config/env", () => ({ env: { get CHATBOT_ENABLED() { return mocks.enabled; } } }));
vi.mock("../ai/qa/qa-chat", () => ({ streamClubQaChat: mocks.streamClubQaChat }));
vi.mock("../config/logger", () => ({ logger: { error: vi.fn() } }));

// --- Imports (after mocks) ---
import type { AppEnv } from "../types";
import { errorHandler } from "../middleware/error";
import { qaRoutes } from "./qa.routes";

function makeApp() {
  const app = new Hono<AppEnv>();
  app.onError(errorHandler);
  app.route("/qa", qaRoutes);
  return app;
}

function post(body: unknown) {
  return makeApp().request("/qa/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /qa/chat", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.enabled = true; });

  it("returns 503 when the chatbot is disabled", async () => {
    mocks.enabled = false;
    const res = await post({ messages: [{ id: "1" }] });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "CHATBOT_DISABLED" });
  });

  it("delegates to streamClubQaChat with the session user and returns its Response", async () => {
    mocks.streamClubQaChat.mockResolvedValue(new Response("stream", { headers: { "x-test": "1" } }));
    const res = await post({ messages: [{ id: "1", role: "user", parts: [] }], locale: "de" });
    expect(res.headers.get("x-test")).toBe("1");
    expect(mocks.streamClubQaChat).toHaveBeenCalledWith({
      messages: [{ id: "1", role: "user", parts: [] }],
      user: mocks.user,
      locale: "de",
    });
    await res.body?.cancel();
  });

  it("rejects an empty messages array with a 400", async () => {
    const res = await post({ messages: [] });
    expect(res.status).toBe(400);
  });

  it("rejects an oversized body with a 413 before validating it", async () => {
    // The contract's own bounds still admit 60 messages x 30 parts x 8000
    // chars — roughly 9.6 MB — so bodyLimit is the route's real size gate.
    // 413 rather than 400 also pins the middleware order: this body's single
    // text part is over MAX_TEXT_CHARS, so a 400 would mean bodyLimit ran late.
    const res = await post({
      messages: [
        { id: "1", role: "user", parts: [{ type: "text", text: "x".repeat(600 * 1024) }] },
      ],
    });
    expect(res.status).toBe(413);
  });
});
