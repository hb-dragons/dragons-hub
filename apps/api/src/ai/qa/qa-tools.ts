import { z } from "zod";
import { isReferee } from "@dragons/shared";
import { defineTool, type ChatTool } from "../tool-kit";
import {
  findClubMatches,
  getClubRecord,
  getTeamForm,
} from "../../services/public/match-finder.service";
import {
  findVenues,
  getHallTimes,
  getTeamLeagueTable,
  getTeamStaff,
} from "../../services/assistant/club-info.service";
import { getRefereeDuties } from "../../services/assistant/referee-duties.service";
import type { QaUser } from "./qa-context";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const periodFields = {
  dateFrom: dateString.optional().describe("First day, inclusive. Copy it from the Calendar section."),
  dateTo: dateString.optional().describe("Last day, inclusive."),
};
const teamApiId = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("One club team's teamApiId from the Club teams section; omit for the whole club.");
const venueNamePart = z.string().min(2).max(100).optional().describe("Part of the venue name.");
const side = z.enum(["home", "away"]).optional().describe("Only home games or only away games.");

const findMatchesInput = z.object({
  ...periodFields,
  teamApiId,
  side,
  venue: venueNamePart,
  status: z
    .enum(["played", "upcoming"])
    .optional()
    .describe("played: has a final score, newest first. upcoming: today or later, no score yet."),
});

const recordInput = z.object({ ...periodFields, teamApiId, side });

const oneTeam = z.object({
  teamApiId: z.number().int().positive().describe("The club team's teamApiId from the Club teams section."),
});

const venueInput = z.object({
  matchId: z.number().int().positive().optional().describe("The id of a game from find_matches."),
  name: venueNamePart,
});

const hallTimesInput = z.object({
  ...periodFields,
  venue: venueNamePart,
  teamApiId: teamApiId.describe("A club team's teamApiId: its home halls."),
});

/** The tools every signed-in member gets. */
const memberTools: ChatTool[] = [
  defineTool(
    "find_matches",
    "The club's games, filtered by period, team, home or away, venue, and played or upcoming. Without a period it covers the active season. Each row has the Berlin date, weekday and time, both teams, league, venue, score and the club team's result (W/L), plus cancelled, forfeited and rescheduled flags. At most 30 rows; moreResults says when a narrower query is needed. Do not count wins or losses from these rows: use get_record.",
    findMatchesInput,
    (i) => findClubMatches(i),
  ),
  defineTool(
    "get_record",
    "Wins, losses, points for and against, counted on the server, for one club team or the whole club, over a period (default: the active season) and optionally only home or away games. Call this for any 'how many games did we win/lose' question. For the whole club a game between two club teams counts once per side, as one win and one loss.",
    recordInput,
    (i) => getClubRecord(i),
  ),
  defineTool(
    "get_team_form",
    "A club team's last five results (newest first) and its current winning or losing streak this season.",
    oneTeam,
    (i) => getTeamForm(i.teamApiId),
  ),
  defineTool(
    "get_standings",
    "The league table of one club team's league this season: position, games, wins, losses and league points per team, with the club's own teams marked. Null when the team plays in no league.",
    oneTeam,
    (i) => getTeamLeagueTable(i.teamApiId),
  ),
  defineTool(
    "get_venue",
    "Name, address and a map link for a hall. Pass the matchId of a game from find_matches for 'where is the game', or part of the hall's name.",
    venueInput,
    (i) => findVenues(i),
  ),
  defineTool(
    "get_hall_times",
    "The days and time windows the club holds its halls (from the city's hall allocation), or the day a hall is closed. Filter by part of a hall name, or by a club team for the halls of its home games. Defaults to today and the next 13 days. This says when a hall is the club's, not which team trains there.",
    hallTimesInput,
    (i) => getHallTimes(i),
  ),
  defineTool(
    "get_team_staff",
    "The coaches of one club team this season: name, role (trainer or co_trainer) and licence. No contact details are available.",
    oneTeam,
    (i) => getTeamStaff(i.teamApiId),
  ),
];

/**
 * The referee's own duties. Built per session from the session user, and the
 * executor checks the referee link again: whoever the model claims to be, it
 * can only read the signed-in referee's games. The input takes no fields, so
 * no id can be smuggled in.
 */
export function refereeDutiesTool(user: QaUser): ChatTool {
  return defineTool(
    "get_my_referee_duties",
    "The signed-in referee's own upcoming games (date, time, game, venue, slot) and the open referee slots they could take, as the referee hub shows them. Read-only: taking or dropping a slot happens in the referee hub, not here.",
    z.strictObject({}),
    async () => {
      if (!isReferee(user)) throw new Error("Only a referee can read referee duties");
      return getRefereeDuties(user.refereeId);
    },
  );
}

/**
 * The tools offered to one signed-in user. A tool the user may not use is
 * absent, not merely refused, so the model never learns it exists.
 */
export function qaToolsFor(user: QaUser): ChatTool[] {
  return isReferee(user) ? [...memberTools, refereeDutiesTool(user)] : memberTools;
}
