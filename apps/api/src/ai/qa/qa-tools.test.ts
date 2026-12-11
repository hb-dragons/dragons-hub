import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  findClubMatches: vi.fn(),
  getClubRecord: vi.fn(),
  getTeamForm: vi.fn(),
  findVenues: vi.fn(),
  getHallTimes: vi.fn(),
  getTeamLeagueTable: vi.fn(),
  getTeamStaff: vi.fn(),
  getRefereeDuties: vi.fn(),
}));
vi.mock("../../services/public/match-finder.service", () => ({
  findClubMatches: m.findClubMatches,
  getClubRecord: m.getClubRecord,
  getTeamForm: m.getTeamForm,
}));
vi.mock("../../services/assistant/club-info.service", () => ({
  findVenues: m.findVenues,
  getHallTimes: m.getHallTimes,
  getTeamLeagueTable: m.getTeamLeagueTable,
  getTeamStaff: m.getTeamStaff,
}));

vi.mock("../../services/assistant/referee-duties.service", () => ({
  getRefereeDuties: m.getRefereeDuties,
}));

// --- Imports (after mocks) ---
import { qaToolsFor, refereeDutiesTool } from "./qa-tools";

const MEMBER = { name: "Mia Member", role: null, personId: null, refereeId: null };
const REFEREE = { ...MEMBER, refereeId: 33 };
const qaTools = qaToolsFor(MEMBER);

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
      "get_hall_times",
      "get_record",
      "get_standings",
      "get_team_form",
      "get_team_staff",
      "get_venue",
    ]);
  });

  it("offers get_my_referee_duties only to a user linked to a referee", () => {
    expect(qaToolsFor(MEMBER).map((t) => t.name)).not.toContain("get_my_referee_duties");
    expect(qaToolsFor({ ...MEMBER, role: "admin" }).map((t) => t.name)).not.toContain(
      "get_my_referee_duties",
    );
    expect(qaToolsFor(REFEREE).map((t) => t.name)).toContain("get_my_referee_duties");
  });

  it("get_my_referee_duties reads the session's referee, never model input", async () => {
    m.getRefereeDuties.mockResolvedValue({ myGames: [], openSlots: [], moreOpenSlots: false });
    const tool = qaToolsFor(REFEREE).find((t) => t.name === "get_my_referee_duties")!;

    await tool.execute({});
    await expect(tool.execute({ refereeId: 99 })).rejects.toThrow();

    expect(m.getRefereeDuties).toHaveBeenCalledTimes(1);
    expect(m.getRefereeDuties).toHaveBeenCalledWith(33);
  });

  it("get_my_referee_duties rejects a call for a session without a referee", async () => {
    await expect(refereeDutiesTool(MEMBER).execute({})).rejects.toThrow(/referee/);
    expect(m.getRefereeDuties).not.toHaveBeenCalled();
  });

  it("imports no admin service", () => {
    const source = readFileSync(new URL("./qa-tools.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/services\/admin\//);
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

  it.each([
    ["get_team_form", m.getTeamForm],
    ["get_standings", m.getTeamLeagueTable],
    ["get_team_staff", m.getTeamStaff],
  ])("%s takes one required team", async (name, service) => {
    service.mockResolvedValue("ok");
    expect(await byName(name).execute({ teamApiId: 7 })).toBe("ok");
    expect(service).toHaveBeenCalledWith(7);
    await expect(byName(name).execute({})).rejects.toThrow();
  });

  it("get_venue passes a game id or a name", async () => {
    m.findVenues.mockResolvedValue([]);
    await byName("get_venue").execute({ matchId: 12 });
    await byName("get_venue").execute({ name: "Nord" });
    expect(m.findVenues.mock.calls).toEqual([[{ matchId: 12 }], [{ name: "Nord" }]]);
  });

  it("get_hall_times passes the venue, team and period", async () => {
    m.getHallTimes.mockResolvedValue({ halls: [] });
    const input = { venue: "Nord", teamApiId: 7, dateFrom: "2026-01-01", dateTo: "2026-01-14" };
    await byName("get_hall_times").execute(input);
    expect(m.getHallTimes).toHaveBeenCalledWith(input);
  });
});
