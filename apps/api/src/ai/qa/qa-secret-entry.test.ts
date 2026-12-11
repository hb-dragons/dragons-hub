import { describe, expect, it, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ readSecretEntry: vi.fn() }));
vi.mock("../../services/assistant/secret-knowledge.service", () => ({
  readSecretEntry: m.readSecretEntry,
}));

// --- Imports (after mocks) ---
import { SECRET_ENTRY_TOOL_NAME, secretEntryTool } from "./qa-secret-entry";

const READER = { roles: ["coach" as const], teamIds: [3] };
const WHO = { userId: "u-kim", userName: "Kim" };

describe("secretEntryTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("TZ", "America/Los_Angeles");
  });

  it("reads the entry for the session's reader, on the Berlin day", async () => {
    m.readSecretEntry.mockResolvedValue({ title: "Schrank-PIN", value: "4711" });
    // 23:30 UTC on Jan 19 is already Jan 20 in Berlin, still Jan 19 in Los Angeles.
    const tool = secretEntryTool(READER, WHO, () => new Date("2026-01-19T23:30:00Z"));

    expect(tool.name).toBe(SECRET_ENTRY_TOOL_NAME);
    expect(await tool.execute({ entryId: 5 })).toEqual({ title: "Schrank-PIN", value: "4711" });
    expect(m.readSecretEntry).toHaveBeenCalledWith(READER, 5, WHO, "2026-01-20");
  });

  it("takes only an entry id from the model", () => {
    const tool = secretEntryTool(READER, WHO);

    expect(tool.inputSchema.safeParse({ entryId: 5 }).success).toBe(true);
    expect(tool.inputSchema.safeParse({ entryId: 5, roles: ["admin"] }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ entryId: 0 }).success).toBe(false);
  });

  it("defaults to the current time", async () => {
    m.readSecretEntry.mockResolvedValue({ title: "t", value: "v" });
    await secretEntryTool(READER, WHO).execute({ entryId: 1 });
    expect(m.readSecretEntry).toHaveBeenCalledWith(READER, 1, WHO, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });
});
