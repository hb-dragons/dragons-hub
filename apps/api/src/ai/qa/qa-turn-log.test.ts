import { describe, expect, it, vi, beforeAll, beforeEach, afterAll } from "vitest";
import type { UIMessage, UIMessageChunk } from "ai";

const h = vi.hoisted(() => ({ db: null as unknown, warn: vi.fn() }));

vi.mock("../../config/database", () => ({
  getDb: () =>
    new Proxy({}, { get: (_t, prop) => (h.db as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("../../config/logger", () => ({ logger: { warn: h.warn } }));

// --- Imports (after mocks) ---
import {
  UNANSWERED_TOOL_NAME,
  hideToolChunks,
  lastUserQuestion,
  logChatbotTurn,
  reportUnansweredTool,
  turnRecord,
} from "./qa-turn-log";
import { setupTestDb, resetTestDb, closeTestDb, type TestDbContext } from "../../test/setup-test-db";

let ctx: TestDbContext;

beforeAll(async () => {
  ctx = await setupTestDb();
  h.db = ctx.db;
});

beforeEach(async () => {
  await resetTestDb(ctx);
  h.db = ctx.db;
  vi.clearAllMocks();
});

afterAll(async () => {
  await closeTestDb(ctx);
});

const user = (text: string, id = "u"): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
const assistant = (text: string): UIMessage => ({ id: "a", role: "assistant", parts: [{ type: "text", text }] });

async function drain(stream: ReadableStream<UIMessageChunk>): Promise<UIMessageChunk[]> {
  const out: UIMessageChunk[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out.push(value);
  }
}

function streamOf(chunks: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start(c) {
      for (const chunk of chunks) c.enqueue(chunk);
      c.close();
    },
  });
}

describe("reportUnansweredTool", () => {
  it("is named for the flag and does nothing but acknowledge", async () => {
    expect(reportUnansweredTool.name).toBe(UNANSWERED_TOOL_NAME);
    expect(await reportUnansweredTool.execute({})).toEqual({ recorded: true });
  });
});

describe("hideToolChunks", () => {
  it("drops every chunk of the hidden tool's calls and passes everything else through", async () => {
    const chunks: UIMessageChunk[] = [
      { type: "start" },
      { type: "start-step" },
      { type: "tool-input-start", toolCallId: "h1", toolName: UNANSWERED_TOOL_NAME },
      { type: "tool-input-delta", toolCallId: "h1", inputTextDelta: "{}" },
      { type: "tool-input-available", toolCallId: "h1", toolName: UNANSWERED_TOOL_NAME, input: {} },
      { type: "tool-output-available", toolCallId: "h1", output: { recorded: true } },
      { type: "tool-input-available", toolCallId: "v1", toolName: "list_matches", input: {} },
      { type: "tool-output-available", toolCallId: "v1", output: [] },
      { type: "finish-step" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "Dazu habe ich keine Informationen." },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];

    const out = await drain(hideToolChunks(streamOf(chunks), [UNANSWERED_TOOL_NAME]));

    expect(out.some((c) => "toolCallId" in c && c.toolCallId === "h1")).toBe(false);
    expect(out).toEqual(chunks.filter((c) => !("toolCallId" in c && c.toolCallId === "h1")));
  });
});

describe("lastUserQuestion", () => {
  it("takes the text of the latest user message, joining its text parts", () => {
    const messages: UIMessage[] = [
      user("erste Frage", "1"),
      assistant("Antwort"),
      { id: "2", role: "user", parts: [{ type: "text", text: "Wann spielt" }, { type: "text", text: "die U16? " }] },
    ];
    expect(lastUserQuestion(messages)).toBe("Wann spielt\ndie U16?");
  });

  it("answers null when the latest user message has no text, or there is none", () => {
    expect(lastUserQuestion([{ id: "1", role: "user", parts: [{ type: "text", text: "  " }] }])).toBeNull();
    expect(lastUserQuestion([assistant("hi")])).toBeNull();
    expect(lastUserQuestion([])).toBeNull();
  });
});

describe("turnRecord", () => {
  it("keeps only the name of a secret-entry call, never its input or the value it returned", () => {
    const step = {
      toolCalls: [{ toolName: "get_secret_entry", input: { entryId: 3 } }],
      toolResults: [{ toolName: "get_secret_entry", output: { title: "Schrank-PIN", value: "4711-geheim" } }],
    };

    const row = turnRecord({ question: "Wie lautet die Schrank-PIN?", steps: [step] });

    expect(row.toolNames).toEqual(["get_secret_entry"]);
    expect(JSON.stringify(row)).not.toContain("4711-geheim");
    expect(JSON.stringify(row)).not.toContain("entryId");
  });

  it("lists the data tools in call order and turns the report tool into the flag", () => {
    expect(
      turnRecord({
        question: "q",
        steps: [
          { toolCalls: [{ toolName: "get_dashboard" }, { toolName: "list_matches" }] },
          { toolCalls: [{ toolName: UNANSWERED_TOOL_NAME }] },
        ],
        locale: "de",
      }),
    ).toEqual({ question: "q", toolNames: ["get_dashboard", "list_matches"], unanswered: true, locale: "de" });
  });

  it("is answered when the report tool was not called", () => {
    expect(turnRecord({ question: "q", steps: [{ toolCalls: [] }] })).toEqual({
      question: "q",
      toolNames: [],
      unanswered: false,
      locale: null,
    });
  });
});

describe("logChatbotTurn", () => {
  it("never stores what a tool returned, only the tool's name", async () => {
    const secret = "Schrank-PIN 4711";
    // A finished step as streamText hands it over: the call with its input and
    // the result with its output, both carrying the secret.
    const step = {
      toolCalls: [{ toolName: "get_knowledge_value", input: { query: secret } }],
      toolResults: [{ toolName: "get_knowledge_value", output: { value: secret } }],
      text: `Die PIN lautet ${secret}.`,
    };

    await logChatbotTurn({ messages: [user("Wie lautet die Schrank-PIN?")], steps: [step], locale: "de" });

    const rows = await ctx.client.query(`SELECT * FROM chatbot_turns`);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      question: "Wie lautet die Schrank-PIN?",
      tool_names: ["get_knowledge_value"],
      unanswered: false,
    });
    expect(JSON.stringify(rows.rows)).not.toContain("4711");
  });

  it("writes an unanswered row for a turn that called the report tool", async () => {
    await logChatbotTurn({
      messages: [user("Wer hat den Hallenschlüssel?")],
      steps: [{ toolCalls: [{ toolName: UNANSWERED_TOOL_NAME }] }],
    });
    const rows = await ctx.client.query(`SELECT unanswered, tool_names FROM chatbot_turns`);
    expect(rows.rows).toEqual([{ unanswered: true, tool_names: [] }]);
  });

  it("writes nothing when there is no user question", async () => {
    await logChatbotTurn({ messages: [assistant("hi")], steps: [] });
    expect((await ctx.client.query(`SELECT 1 FROM chatbot_turns`)).rows).toHaveLength(0);
  });

  it("swallows a failing write and logs a warning instead of throwing", async () => {
    h.db = {
      insert: () => {
        throw new Error("db down");
      },
    };

    await expect(
      logChatbotTurn({ messages: [user("q")], steps: [] }),
    ).resolves.toBeUndefined();
    expect(h.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "Failed to log chatbot turn",
    );
  });
});
