import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  getHomeDashboard: vi.fn(),
  getStandings: vi.fn(),
  findClubMatches: vi.fn(),
  getClubRecord: vi.fn(),
}));
vi.mock("../../services/public/home-dashboard.service", () => ({ getHomeDashboard: m.getHomeDashboard }));
vi.mock("../../services/admin/standings-admin.service", () => ({ getStandings: m.getStandings }));
vi.mock("../../services/public/match-finder.service", () => ({
  findClubMatches: m.findClubMatches,
  getClubRecord: m.getClubRecord,
}));

// --- Imports (after mocks) ---
import { qaTools } from "./qa-tools";

function byName(name: string) {
  const t = qaTools.find((x) => x.name === name);
  if (!t) throw new Error(`tool ${name} missing`);
  return t;
}

describe("qaTools", () => {
  beforeEach(() => vi.clearAllMocks());

  it("exposes the tool set", () => {
    expect(qaTools.map((t) => t.name).sort()).toEqual([
      "find_matches",
      "get_dashboard",
      "get_record",
      "get_standings",
    ]);
  });

  it("reads match data through no admin service", () => {
    const source = readFileSync(new URL("./qa-tools.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/services\/admin\/match-/);
  });

  it("get_dashboard calls getHomeDashboard", async () => {
    m.getHomeDashboard.mockResolvedValue({ nextGame: null });
    const r = await byName("get_dashboard").execute({});
    expect(m.getHomeDashboard).toHaveBeenCalled();
    expect(r).toEqual({ nextGame: null });
  });

  it("get_standings calls getStandings", async () => {
    m.getStandings.mockResolvedValue([]);
    await byName("get_standings").execute({});
    expect(m.getStandings).toHaveBeenCalled();
  });

  it("find_matches passes the filters through and returns the service result", async () => {
    m.findClubMatches.mockResolvedValue({ games: [], total: 0, moreResults: false });
    const input = {
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      teamApiId: 7,
      side: "home",
      venue: "Nord",
      status: "upcoming",
    };
    const r = await byName("find_matches").execute(input);
    expect(m.findClubMatches).toHaveBeenCalledWith(input);
    expect(r).toEqual({ games: [], total: 0, moreResults: false });
  });

  it("find_matches rejects a malformed date and an unknown status", async () => {
    await expect(byName("find_matches").execute({ dateFrom: "20-06-2026" })).rejects.toThrow();
    await expect(byName("find_matches").execute({ status: "cancelled" })).rejects.toThrow();
  });

  it("get_record passes the filters through", async () => {
    m.getClubRecord.mockResolvedValue({ games: 1, wins: 1, losses: 0, pointsFor: 80, pointsAgainst: 70 });
    const r = await byName("get_record").execute({ side: "home", dateFrom: "2025-11-01", dateTo: "2025-11-30" });
    expect(m.getClubRecord).toHaveBeenCalledWith({ side: "home", dateFrom: "2025-11-01", dateTo: "2025-11-30" });
    expect(r).toMatchObject({ wins: 1 });
  });
});
