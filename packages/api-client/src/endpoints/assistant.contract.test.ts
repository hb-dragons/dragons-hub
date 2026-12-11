import { describe, it, expect, vi } from "vitest";
import {
  chatbotUnansweredQuerySchema,
  knowledgeEntryBodySchema,
  knowledgeEntryUpdateSchema,
} from "@dragons/contracts";
import { ApiClient } from "../client";
import { assistantEndpoints } from "./assistant";

function recordingClient() {
  const calls: string[] = [];
  const requests: { url: string; method: string; body: unknown }[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(String(url));
    requests.push({
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return new Response('{"items":[],"total":0}', {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  const client = new ApiClient({
    baseUrl: "https://example.test",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  return { api: assistantEndpoints(client), calls, requests };
}

describe("assistant request queries satisfy @dragons/contracts schemas", () => {
  it("unanswered query parses against chatbotUnansweredQuerySchema", async () => {
    const { api, calls } = recordingClient();
    await api.unanswered({ limit: 20, offset: 40 });
    const url = new URL(calls[0]!);
    expect(url.pathname).toBe("/admin/assistant/unanswered");
    expect(chatbotUnansweredQuerySchema.parse(Object.fromEntries(url.searchParams))).toEqual({
      limit: 20,
      offset: 40,
    });
  });

  it("sends no query when called bare, which the schema defaults", async () => {
    const { api, calls } = recordingClient();
    await expect(api.unanswered()).resolves.toEqual({ items: [], total: 0 });
    const url = new URL(calls[0]!);
    expect(url.search).toBe("");
    expect(chatbotUnansweredQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });
});

describe("knowledge entry requests satisfy @dragons/contracts schemas", () => {
  it("create body parses against knowledgeEntryBodySchema", async () => {
    const { api, requests } = recordingClient();
    await api.createKnowledge({
      title: "Ballwagen",
      body: "Im Geräteraum.",
      category: "Halle",
      audienceRoles: ["coach"],
      audienceTeamId: 4714,
      sensitive: false,
      validUntil: "2026-06-30",
    });
    expect(requests[0]).toMatchObject({ method: "POST" });
    expect(new URL(requests[0]!.url).pathname).toBe("/admin/assistant/knowledge");
    const parsed = knowledgeEntryBodySchema.safeParse(requests[0]!.body);
    expect(parsed.error?.issues).toBeUndefined();
  });

  it("patch body parses against knowledgeEntryUpdateSchema", async () => {
    const { api, requests } = recordingClient();
    await api.updateKnowledge(3, { sensitive: true, validUntil: null });
    expect(requests[0]).toMatchObject({ method: "PATCH" });
    expect(new URL(requests[0]!.url).pathname).toBe("/admin/assistant/knowledge/3");
    const parsed = knowledgeEntryUpdateSchema.safeParse(requests[0]!.body);
    expect(parsed.error?.issues).toBeUndefined();
  });

  it("lists and deletes on the knowledge paths", async () => {
    const { api, requests } = recordingClient();
    await api.knowledge();
    await api.deleteKnowledge(3);
    await api.knowledgeAccess(3);
    expect(requests.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ["GET", "/admin/assistant/knowledge"],
      ["DELETE", "/admin/assistant/knowledge/3"],
      ["GET", "/admin/assistant/knowledge/3/access"],
    ]);
  });
});
