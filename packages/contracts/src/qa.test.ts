import { describe, expect, it } from "vitest";
import {
  qaChatBodySchema,
  chatbotUnansweredQuerySchema,
  knowledgeEntryBodySchema,
  knowledgeEntryUpdateSchema,
  knowledgeEntryIdParamSchema,
} from "./qa";

const message = (text = "Wann spielt die U18?") => ({
  id: "1",
  role: "user" as const,
  parts: [{ type: "text", text }],
});

describe("qaChatBodySchema", () => {
  it("accepts a non-empty messages array and optional locale", () => {
    expect(qaChatBodySchema.safeParse({ messages: [message()], locale: "de" }).success).toBe(true);
    expect(qaChatBodySchema.safeParse({ messages: [message()] }).success).toBe(true);
  });

  it("tolerates extra fields the AI SDK adds to a message or part", () => {
    const result = qaChatBodySchema.safeParse({
      messages: [{ ...message(), metadata: { createdAt: 1 }, parts: [{ type: "text", text: "hi", state: "done" }] }],
    });
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it("rejects a message without a recognised role", () => {
    expect(qaChatBodySchema.safeParse({ messages: [{ id: "1" }] }).success).toBe(false);
    expect(
      qaChatBodySchema.safeParse({ messages: [{ ...message(), role: "tool" }] }).success,
    ).toBe(false);
  });

  it("rejects an unbounded messages array", () => {
    const many = Array.from({ length: 61 }, () => message());
    expect(qaChatBodySchema.safeParse({ messages: many }).success).toBe(false);
  });

  it("rejects a single enormous text part", () => {
    expect(
      qaChatBodySchema.safeParse({ messages: [message("x".repeat(8001))] }).success,
    ).toBe(false);
  });

  it("rejects an unbounded parts array", () => {
    const parts = Array.from({ length: 56 }, () => ({ type: "text", text: "x" }));
    expect(qaChatBodySchema.safeParse({ messages: [{ ...message(), parts }] }).success).toBe(
      false,
    );
  });

  it("rejects a key the body schema does not declare", () => {
    expect(
      qaChatBodySchema.safeParse({ messages: [message()], model: "gpt-4" }).success,
    ).toBe(false);
  });

  // The AI SDK's DefaultChatTransport appends these to the caller's body. Both
  // the web widget and the native screen use it unmodified, so a strict schema
  // that omits them makes every chat request a 400.
  // `apps/api/src/routes/qa-chat-transport.contract.test.ts` drives the real
  // transport; these cases pin the fields at the unit level.
  it("accepts the AI SDK transport envelope", () => {
    const result = qaChatBodySchema.safeParse({
      messages: [message()],
      locale: "de",
      id: "chat-1",
      trigger: "submit-message",
      messageId: "m1",
    });
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it("bounds the envelope fields", () => {
    expect(
      qaChatBodySchema.safeParse({ messages: [message()], id: "x".repeat(201) }).success,
    ).toBe(false);
    expect(
      qaChatBodySchema.safeParse({ messages: [message()], trigger: "x".repeat(51) }).success,
    ).toBe(false);
  });

  it("rejects an empty messages array", () => {
    expect(qaChatBodySchema.safeParse({ messages: [] }).success).toBe(false);
  });

  it("rejects a missing messages field", () => {
    expect(qaChatBodySchema.safeParse({ locale: "de" }).success).toBe(false);
  });
});

describe("chatbotUnansweredQuerySchema", () => {
  it("defaults to the first page of 50", () => {
    expect(chatbotUnansweredQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it("coerces query-string numbers", () => {
    expect(chatbotUnansweredQuerySchema.parse({ limit: "20", offset: "40" })).toEqual({ limit: 20, offset: 40 });
  });

  it("rejects a page size outside 1-100 and a negative offset", () => {
    expect(chatbotUnansweredQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(chatbotUnansweredQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(chatbotUnansweredQuerySchema.safeParse({ offset: "-1" }).success).toBe(false);
  });
});

describe("knowledge entry contracts", () => {
  it("defaults a new entry to every member, not sensitive, no expiry", () => {
    expect(knowledgeEntryBodySchema.parse({ title: " Ballwagen ", body: "Im Geräteraum", category: "Halle" })).toEqual({
      title: "Ballwagen",
      body: "Im Geräteraum",
      category: "Halle",
      audienceRoles: [],
      audienceTeamId: null,
      sensitive: false,
      validUntil: null,
    });
  });

  it("accepts known roles only, each once", () => {
    const base = { title: "t", body: "b", category: "c" };
    expect(knowledgeEntryBodySchema.safeParse({ ...base, audienceRoles: ["coach", "teamManager"] }).success).toBe(true);
    expect(knowledgeEntryBodySchema.safeParse({ ...base, audienceRoles: ["member"] }).success).toBe(false);
    expect(knowledgeEntryBodySchema.safeParse({ ...base, audienceRoles: ["coach", "coach"] }).success).toBe(false);
    expect(knowledgeEntryBodySchema.safeParse({ ...base, validUntil: "31.12.2026" }).success).toBe(false);
    expect(knowledgeEntryBodySchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });

  it("a patch keeps left-out fields out instead of resetting them to defaults", () => {
    expect(knowledgeEntryUpdateSchema.parse({ title: "Neu" })).toEqual({ title: "Neu" });
    expect(knowledgeEntryUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("coerces the id param", () => {
    expect(knowledgeEntryIdParamSchema.parse({ id: "7" })).toEqual({ id: 7 });
  });
});
