import { describe, expect, it } from "vitest";
import type { MatchListItem } from "@dragons/shared";
import type { PublicTeam } from "@dragons/api-client";
import {
  filterByTeams,
  pairs,
  parseStoredSelection,
  pruneSelection,
  teamFilterLabel,
  teamOptions,
  toggleTeam,
  type TeamOption,
} from "./team-filter";

function team(overrides: Partial<PublicTeam>): PublicTeam {
  return {
    id: 1,
    apiTeamPermanentId: 100,
    seasonTeamId: 1,
    teamCompetitionId: 1,
    name: "Hanover Basketball Dragons",
    nameShort: null,
    customName: null,
    clubId: 4121,
    isOwnClub: true,
    verzicht: false,
    dataHash: null,
    badgeColor: null,
    estimatedGameDuration: null,
    displayOrder: 0,
    createdAt: "2026-03-03T00:00:00.000Z",
    updatedAt: "2026-03-03T00:00:00.000Z",
    ...overrides,
  };
}

function match(overrides: Partial<MatchListItem>): MatchListItem {
  return {
    id: 1,
    homeTeamApiId: 100,
    guestTeamApiId: 900,
    homeIsOwnClub: true,
    guestIsOwnClub: false,
    ...overrides,
  } as MatchListItem;
}

const HERREN_1: TeamOption = { apiId: 100, name: "Herren 1", badgeColor: "teal" };
const DAMEN_1: TeamOption = { apiId: 200, name: "Damen 1", badgeColor: "rose" };
const U12: TeamOption = { apiId: 300, name: "U12", badgeColor: "violet" };
const OPTIONS = [DAMEN_1, HERREN_1, U12];

describe("teamOptions", () => {
  it("offers the club's own squads in the club's order, named as the club names them", () => {
    const options = teamOptions([
      team({ apiTeamPermanentId: 100, customName: "Herren 1", badgeColor: "teal", displayOrder: 2 }),
      team({ apiTeamPermanentId: 200, customName: "Damen 1", badgeColor: "rose", displayOrder: 0 }),
    ]);
    expect(options).toEqual([DAMEN_1, HERREN_1]);
  });

  it("falls back to the federation name when the club set none", () => {
    expect(teamOptions([team({ customName: null })])[0]?.name).toBe("Hanover Basketball Dragons");
  });

  it("leaves out opponents and squads withdrawn this season", () => {
    const options = teamOptions([
      team({ apiTeamPermanentId: 1, isOwnClub: false }),
      team({ apiTeamPermanentId: 2, isOwnClub: null }),
      team({ apiTeamPermanentId: 3, verzicht: true }),
      team({ apiTeamPermanentId: 4, verzicht: null }),
    ]);
    expect(options.map((option) => option.apiId)).toEqual([4]);
  });

  it("does not reorder the list it was given", () => {
    const teams = [team({ displayOrder: 2 }), team({ displayOrder: 1 })];
    teamOptions(teams);
    expect(teams.map((t) => t.displayOrder)).toEqual([2, 1]);
  });
});

describe("filterByTeams", () => {
  const herrenHome = match({ id: 1, homeTeamApiId: 100 });
  const herrenAway = match({ id: 2, homeTeamApiId: 900, guestTeamApiId: 100, homeIsOwnClub: false, guestIsOwnClub: true });
  const damenHome = match({ id: 3, homeTeamApiId: 200 });
  const all = [herrenHome, herrenAway, damenHome];

  it("keeps everything when no team is selected", () => {
    expect(filterByTeams(all, [])).toBe(all);
  });

  it("keeps a squad's home and away games", () => {
    expect(filterByTeams(all, [100])).toEqual([herrenHome, herrenAway]);
  });

  it("keeps the games of every selected squad, in the list's order", () => {
    expect(filterByTeams(all, [200, 100])).toEqual(all);
  });

  it("does not match an opponent that happens to carry a selected id", () => {
    const opponentOnly = match({ id: 4, homeTeamApiId: 100, homeIsOwnClub: false, guestIsOwnClub: true, guestTeamApiId: 200 });
    expect(filterByTeams([opponentOnly], [100])).toEqual([]);
  });
});

describe("toggleTeam", () => {
  it("adds a squad that is off", () => {
    expect(toggleTeam([100], 300)).toEqual([100, 300]);
  });

  it("removes a squad that is on", () => {
    expect(toggleTeam([100, 300], 100)).toEqual([300]);
  });

  it("returns a new list rather than changing the one passed in", () => {
    const selection = [100];
    toggleTeam(selection, 300);
    expect(selection).toEqual([100]);
  });
});

describe("pruneSelection", () => {
  it("returns the same list when every id is still offered", () => {
    const selection = [100, 300];
    expect(pruneSelection(selection, OPTIONS)).toBe(selection);
  });

  it("drops a squad the sheet no longer offers", () => {
    expect(pruneSelection([100, 999], OPTIONS)).toEqual([100]);
  });
});

describe("teamFilterLabel", () => {
  it("says all teams for the empty selection", () => {
    expect(teamFilterLabel([], OPTIONS)).toEqual({ kind: "all" });
  });

  it("names a single squad", () => {
    expect(teamFilterLabel([100], OPTIONS)).toEqual({ kind: "names", text: "Herren 1" });
  });

  it("names two squads in the sheet's order, not the order they were tapped", () => {
    expect(teamFilterLabel([300, 200], OPTIONS)).toEqual({ kind: "names", text: "Damen 1, U12" });
  });

  it("counts three or more", () => {
    expect(teamFilterLabel([100, 200, 300], OPTIONS)).toEqual({ kind: "count", count: 3 });
  });

  it("counts a selection whose names have not loaded, rather than claiming all teams", () => {
    expect(teamFilterLabel([100], [])).toEqual({ kind: "count", count: 1 });
  });
});

describe("parseStoredSelection", () => {
  it("reads a stored list of ids", () => {
    expect(parseStoredSelection("[100,300]")).toEqual([100, 300]);
  });

  it("treats nothing stored as no selection", () => {
    expect(parseStoredSelection(null)).toEqual([]);
    expect(parseStoredSelection("")).toEqual([]);
  });

  it("treats a value that is not a list as no selection", () => {
    expect(parseStoredSelection("{\"a\":1}")).toEqual([]);
    expect(parseStoredSelection("not json")).toEqual([]);
  });

  it("drops entries that are not ids, and duplicates", () => {
    expect(parseStoredSelection("[100,\"200\",null,1.5,-3,100]")).toEqual([100]);
  });
});

describe("pairs", () => {
  it("lays the options out two to a row", () => {
    expect(pairs([1, 2, 3, 4])).toEqual([[1, 2], [3, 4]]);
  });

  it("leaves an odd last option on a row of its own", () => {
    expect(pairs([1, 2, 3])).toEqual([[1, 2], [3]]);
  });

  it("has no rows for no options", () => {
    expect(pairs([])).toEqual([]);
  });
});
