import { describe, it, expect, vi } from "vitest";
import { chatbotUnansweredQuerySchema } from "@dragons/contracts";
import { ApiClient } from "../client";
import { assistantEndpoints } from "./assistant";

function recordingClient() {
  const calls: string[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request) => {
    calls.push(String(url));
    return new Response('{"items":[],"total":0}', {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  const client = new ApiClient({
    baseUrl: "https://example.test",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  return { api: assistantEndpoints(client), calls };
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
