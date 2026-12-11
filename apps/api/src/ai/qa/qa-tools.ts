import { z } from "zod";
import { defineTool, type ChatTool } from "../tool-kit";
import { getHomeDashboard } from "../../services/public/home-dashboard.service";
import { getStandings } from "../../services/admin/standings-admin.service";
import { findClubMatches, getClubRecord } from "../../services/public/match-finder.service";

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
const side = z.enum(["home", "away"]).optional().describe("Only home games or only away games.");

const findMatchesInput = z.object({
  ...periodFields,
  teamApiId,
  side,
  venue: z.string().min(2).max(100).optional().describe("Part of the venue name."),
  status: z
    .enum(["played", "upcoming"])
    .optional()
    .describe("played: has a final score, newest first. upcoming: today or later, no score yet."),
});

const recordInput = z.object({ ...periodFields, teamApiId, side });

export const qaTools: ChatTool[] = [
  defineTool(
    "get_dashboard",
    "Club overview: the next game, the last few results, upcoming fixtures, and season win/loss totals. Call this for 'what's next', 'how are we doing', or 'how did the last games go'.",
    z.object({}),
    () => getHomeDashboard(),
  ),
  defineTool(
    "get_standings",
    "Current league tables for the club's tracked leagues, including each team's position. Call this for 'what place is <team> in' or 'show the table'.",
    z.object({}),
    () => getStandings(),
  ),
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
];
