import { describe, expect, it, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  streamText: vi.fn(),
  stepCountIs: vi.fn((n: number) => ({ stepCountIs: n })),
  convertToModelMessages: vi.fn((x: unknown) => x),
  chatbotModel: vi.fn(() => ({ id: "gemini-3.8-flash" })),
  toAiSdkTools: vi.fn(() => ({ get_dashboard: {}, get_standings: {}, list_matches: {} })),
  loadQaPromptContext: vi.fn(),
}));
vi.mock("ai", () => ({ streamText: m.streamText, stepCountIs: m.stepCountIs, convertToModelMessages: m.convertToModelMessages }));
vi.mock("../../config/ai", () => ({ chatbotModel: m.chatbotModel }));
vi.mock("../tool-kit", () => ({ toAiSdkTools: m.toAiSdkTools }));
vi.mock("./qa-tools", () => ({ qaTools: [] }));
vi.mock("./qa-context", () => ({ loadQaPromptContext: m.loadQaPromptContext }));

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
    });
  });

  it("wires model, system prompt, tools and a step cap, then returns a Response", async () => {
    const toResponse = vi.fn(() => new Response("ok"));
    m.streamText.mockReturnValue({ toUIMessageStreamResponse: toResponse });
    const user = { name: "Kim Coach", role: "coach", personId: 7 };

    const res = await streamClubQaChat({
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "table?" }] }],
      user,
      locale: "de",
      now: new Date("2026-12-09T12:00:00Z"),
    });

    expect(m.chatbotModel).toHaveBeenCalled();
    expect(m.loadQaPromptContext).toHaveBeenCalledWith(user);
    const args = m.streamText.mock.calls[0]![0];
    expect(Object.keys(args.tools)).toContain("get_standings");
    expect(args.system).toMatch(/Dragons/);
    // The loaded context and the passed instant both reach the prompt.
    expect(args.system).toContain("Herren 1 (teamApiId 4711, trainer)");
    expect(args.system).toContain("Today: Wednesday 2026-12-09");
    expect(args.stopWhen).toEqual({ stepCountIs: 5 });
    expect(res).toBeInstanceOf(Response);
  });
});
