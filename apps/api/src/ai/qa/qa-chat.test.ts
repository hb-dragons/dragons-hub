import { describe, expect, it, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  streamText: vi.fn(),
  stepCountIs: vi.fn((n: number) => ({ stepCountIs: n })),
  convertToModelMessages: vi.fn((x: unknown) => x),
  chatbotModel: vi.fn(() => ({ id: "gemini-3.8-flash" })),
  toAiSdkTools: vi.fn(() => ({ get_dashboard: {}, get_standings: {}, list_matches: {} })),
  loadQaPromptContext: vi.fn(),
  createUIMessageStreamResponse: vi.fn(() => new Response("ok")),
  hideToolChunks: vi.fn((s: unknown) => ({ filtered: s })),
  logChatbotTurn: vi.fn(),
  qaToolsFor: vi.fn((_user: unknown) => [] as unknown[]),
  secretEntryTool: vi.fn((_reader: unknown, _who: unknown, _now?: Date) => ({ name: "get_secret_entry" })),
}));
vi.mock("ai", () => ({
  streamText: m.streamText,
  stepCountIs: m.stepCountIs,
  convertToModelMessages: m.convertToModelMessages,
  createUIMessageStreamResponse: m.createUIMessageStreamResponse,
}));
vi.mock("../../config/ai", () => ({ chatbotModel: m.chatbotModel }));
vi.mock("../tool-kit", () => ({ toAiSdkTools: m.toAiSdkTools }));
vi.mock("./qa-tools", () => ({ qaToolsFor: m.qaToolsFor }));
vi.mock("./qa-context", () => ({ loadQaPromptContext: m.loadQaPromptContext }));
vi.mock("./qa-secret-entry", () => ({
  SECRET_ENTRY_TOOL_NAME: "get_secret_entry",
  secretEntryTool: m.secretEntryTool,
}));
vi.mock("./qa-turn-log", () => ({
  UNANSWERED_TOOL_NAME: "report_unanswered",
  reportUnansweredTool: { name: "report_unanswered" },
  hideToolChunks: m.hideToolChunks,
  logChatbotTurn: m.logChatbotTurn,
}));

// --- Imports (after mocks) ---
import { streamClubQaChat } from "./qa-chat";

describe("streamClubQaChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.loadQaPromptContext.mockResolvedValue({
      season: { name: "2026/27", startDate: null, endDate: null },
      roster: [{ name: "Herren 1", teamApiId: 4711, leagueName: "Oberliga" }],
      user: {
        name: "Kim Coach",
        roles: ["coach"],
        teams: [{ name: "Herren 1", teamApiId: 4711, leagueName: "Oberliga", role: "trainer" }],
      },
      knowledge: [],
      sensitiveTitles: [],
      reader: { roles: ["coach"], teamIds: [] },
    });
  });

  it("wires model, system prompt, tools and a step cap, then returns a Response", async () => {
    m.streamText.mockReturnValue({ toUIMessageStream: () => "ui-stream" });
    const user = { name: "Kim Coach", role: "coach", personId: 7 };

    const res = await streamClubQaChat({
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "table?" }] }],
      user,
      locale: "de",
      now: new Date("2026-12-09T12:00:00Z"),
    });

    expect(m.chatbotModel).toHaveBeenCalled();
    expect(m.loadQaPromptContext).toHaveBeenCalledWith(user, new Date("2026-12-09T12:00:00Z"));
    // The tool list is built for this session's user.
    expect(m.qaToolsFor).toHaveBeenCalledWith(user);
    const args = m.streamText.mock.calls[0]![0];
    expect(Object.keys(args.tools)).toContain("get_standings");
    expect(args.system).toMatch(/Dragons/);
    // The loaded context and the passed instant both reach the prompt.
    expect(args.system).toContain("Herren 1 (teamApiId 4711, trainer)");
    expect(args.system).toContain("Today: Wednesday 2026-12-09");
    expect(args.stopWhen).toEqual({ stepCountIs: 5 });
    expect(res).toBeInstanceOf(Response);
  });

  it("offers the report tool to the model, hides it from the client, and logs the finished turn", async () => {
    m.streamText.mockReturnValue({ toUIMessageStream: () => "ui-stream" });
    const messages = [{ id: "1", role: "user" as const, parts: [{ type: "text" as const, text: "PIN?" }] }];

    await streamClubQaChat({ messages, user: {}, locale: "en" });

    expect(m.toAiSdkTools).toHaveBeenCalledWith([{ name: "report_unanswered" }]);
    expect(m.hideToolChunks).toHaveBeenCalledWith("ui-stream", ["report_unanswered", "get_secret_entry"]);
    expect(m.createUIMessageStreamResponse).toHaveBeenCalledWith({ stream: { filtered: "ui-stream" } });

    const steps = [{ toolCalls: [{ toolName: "report_unanswered" }] }];
    await m.streamText.mock.calls[0]![0].onFinish({ steps });
    expect(m.logChatbotTurn).toHaveBeenCalledWith({ messages, steps, locale: "en" });
  });

  it("offers the secret-entry tool to a coach, built from the server's reader and the session user", async () => {
    m.streamText.mockReturnValue({ toUIMessageStream: () => "ui-stream" });
    const now = new Date("2026-12-09T12:00:00Z");

    await streamClubQaChat({ messages: [], user: { id: "u-kim", name: " Kim Coach ", role: "coach" }, now });

    expect(m.secretEntryTool).toHaveBeenCalledWith(
      { roles: ["coach"], teamIds: [] },
      { userId: "u-kim", userName: "Kim Coach" },
      now,
    );
    expect(m.toAiSdkTools).toHaveBeenCalledWith([{ name: "report_unanswered" }, { name: "get_secret_entry" }]);
  });

  it("keeps the secret-entry tool from a member without the role, and from a user without an id", async () => {
    m.streamText.mockReturnValue({ toUIMessageStream: () => "ui-stream" });
    m.loadQaPromptContext.mockResolvedValueOnce({
      season: null,
      roster: [],
      user: { name: "Mia", roles: [], teams: [] },
      knowledge: [],
      sensitiveTitles: [],
      reader: { roles: [], teamIds: [] },
    });

    await streamClubQaChat({ messages: [], user: { id: "u-mia", name: "" } });
    await streamClubQaChat({ messages: [], user: { role: "coach" } });

    expect(m.secretEntryTool).not.toHaveBeenCalled();
  });

  it("drops the sensitive titles from the prompt of a user without an id", async () => {
    m.streamText.mockReturnValue({ toUIMessageStream: () => "ui-stream" });
    const withTitle = {
      season: null,
      roster: [],
      user: { name: "Kim", roles: ["coach"], teams: [] },
      knowledge: [],
      sensitiveTitles: [{ id: 3, title: "Schrank-PIN", category: "Halle" }],
      reader: { roles: ["coach"], teamIds: [] },
    };
    m.loadQaPromptContext.mockResolvedValueOnce(withTitle).mockResolvedValueOnce(withTitle);

    await streamClubQaChat({ messages: [], user: { role: "coach" } });
    await streamClubQaChat({ messages: [], user: { id: "u-kim", role: "coach" } });

    expect(m.streamText.mock.calls[0]![0].system).not.toContain("Schrank-PIN");
    expect(m.streamText.mock.calls[1]![0].system).toContain("- [3] Schrank-PIN (Halle)");
  });

  it("names an unnamed coach by nothing rather than an empty string", async () => {
    m.streamText.mockReturnValue({ toUIMessageStream: () => "ui-stream" });

    await streamClubQaChat({ messages: [], user: { id: "u-kim", role: "coach" } });

    expect(m.secretEntryTool).toHaveBeenCalledWith(expect.anything(), { userId: "u-kim", userName: null }, undefined);
  });
});
