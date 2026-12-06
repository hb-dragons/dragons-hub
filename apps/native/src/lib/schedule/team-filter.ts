import type { MatchListItem } from "@dragons/shared";
import type { PublicTeam } from "@dragons/api-client";

/**
 * The Spielplan's team filter: which of the club's squads the list shows.
 *
 * A selection is a list of federation team ids (`apiTeamPermanentId`, the id
 * a match carries as `homeTeamApiId` / `guestTeamApiId`). The empty list means
 * "all teams" — there is no separate "all" flag to fall out of step with it.
 */
export type TeamSelection = readonly number[];

export interface TeamOption {
  apiId: number;
  name: string;
  badgeColor: string | null;
}

/**
 * The squads the sheet offers: the club's own, in the order the club set,
 * minus the ones withdrawn this season — a `verzicht` squad plays no games,
 * so picking it could only ever produce an empty list.
 */
export function teamOptions(teams: readonly PublicTeam[]): TeamOption[] {
  return teams
    .filter((team) => team.isOwnClub === true && team.verzicht !== true)
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((team) => ({
      apiId: team.apiTeamPermanentId,
      name: team.customName ?? team.name,
      badgeColor: team.badgeColor,
    }));
}

/** The matches one of the selected squads plays in; everything when none is selected. */
export function filterByTeams(matches: MatchListItem[], selection: TeamSelection): MatchListItem[] {
  if (selection.length === 0) return matches;
  const ids = new Set(selection);
  return matches.filter(
    (match) =>
      (match.homeIsOwnClub && ids.has(match.homeTeamApiId)) ||
      (match.guestIsOwnClub && ids.has(match.guestTeamApiId)),
  );
}

/** Switch one squad on or off, leaving the rest of the selection as it was. */
export function toggleTeam(selection: TeamSelection, apiId: number): number[] {
  return selection.includes(apiId)
    ? selection.filter((id) => id !== apiId)
    : [...selection, apiId];
}

/**
 * Drop ids the sheet no longer offers. A stored selection outlives the season
 * it was made in; a squad that has since been withdrawn or dissolved would
 * otherwise filter the list down to nothing with no tile to switch it off.
 * Returns the same array when nothing was dropped, so callers can compare by
 * identity.
 */
export function pruneSelection(selection: TeamSelection, options: readonly TeamOption[]): TeamSelection {
  const known = new Set(options.map((option) => option.apiId));
  const kept = selection.filter((id) => known.has(id));
  return kept.length === selection.length ? selection : kept;
}

export type TeamFilterLabel =
  | { kind: "all" }
  | { kind: "names"; text: string }
  | { kind: "count"; count: number };

/** How many squad names the pill spells out before it falls back to a number. */
const MAX_NAMES_IN_PILL = 2;

/**
 * What the pill says. Up to two squads are named in the order the sheet lists
 * them; beyond that the names no longer fit next to the game count. A
 * selection whose names are not known yet (the team list is still loading)
 * is a number too, rather than a pill that claims "all teams".
 */
export function teamFilterLabel(selection: TeamSelection, options: readonly TeamOption[]): TeamFilterLabel {
  if (selection.length === 0) return { kind: "all" };
  const names = options.filter((option) => selection.includes(option.apiId)).map((option) => option.name);
  if (names.length !== selection.length || names.length > MAX_NAMES_IN_PILL) {
    return { kind: "count", count: selection.length };
  }
  return { kind: "names", text: names.join(", ") };
}

/** A stored selection, read defensively: anything that is not a list of ids is no selection. */
export function parseStoredSelection(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is number => Number.isInteger(id) && id > 0))];
  } catch {
    return [];
  }
}

/** The sheet's grid: the options two to a row, a last odd one on its own. */
export function pairs<T>(items: readonly T[]): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += 2) rows.push(items.slice(index, index + 2));
  return rows;
}
