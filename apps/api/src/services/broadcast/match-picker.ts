import { and, asc, eq, gte, ilike, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "../../config/database";
import { matches, leagues, teams } from "@dragons/db/schema";
import { todayInClubZone } from "@dragons/shared";
import { escapeLikePattern } from "../utils/sql";

const homeTeam = alias(teams, "home_team");
const guestTeam = alias(teams, "guest_team");

export interface BroadcastableMatch {
  id: number;
  kickoffDate: string;
  kickoffTime: string;
  homeName: string | null;
  guestName: string | null;
  leagueName: string | null;
}

/**
 * Own-club home games available for broadcast binding (admin match picker).
 *
 * Home games only: the scoreboard panel hangs in the home hall, so an away game
 * can never feed the live board.
 *
 * `scope: "today"` narrows to today's kickoff date in the club timezone —
 * `kickoffDate` is a club-local calendar day, and between club midnight and UTC
 * midnight a UTC date slice would filter on yesterday, hiding the fixture an
 * admin is setting up late in the evening. Anything else (including "all" or
 * omitted) lists the upcoming games from today on, next game first. It used to
 * list every date, oldest first, so the 100-row cap filled up with past seasons
 * and the game being looked for never appeared. Starting at today also keeps
 * earlier seasons out without a season filter.
 *
 * `q` does a case-insensitive substring match against team name/short name,
 * LIKE metacharacters escaped so a literal "%" or "_" in a search term can't be
 * read as a wildcard.
 */
export async function listBroadcastableMatches(opts: {
  q?: string;
  scope?: "today" | "all";
}): Promise<BroadcastableMatch[]> {
  const { q, scope } = opts;
  const today = todayInClubZone();

  const ownIds = await getDb()
    .select({ id: teams.apiTeamPermanentId })
    .from(teams)
    .where(eq(teams.isOwnClub, true));
  const ownIdValues = ownIds.map((r) => r.id);
  if (ownIdValues.length === 0) {
    return [];
  }

  const homeGameFilter = inArray(matches.homeTeamApiId, ownIdValues);

  const dateFilter =
    scope === "today"
      ? eq(matches.kickoffDate, today)
      : gte(matches.kickoffDate, today);

  let textFilter = undefined;
  if (q && q.trim().length > 0) {
    const pattern = `%${escapeLikePattern(q.trim())}%`;
    const matchedTeams = await getDb()
      .select({ id: teams.apiTeamPermanentId })
      .from(teams)
      .where(or(ilike(teams.name, pattern), ilike(teams.nameShort, pattern)));
    const matchedIds = matchedTeams.map((r) => r.id);
    if (matchedIds.length === 0) {
      return [];
    }
    textFilter = or(
      inArray(matches.homeTeamApiId, matchedIds),
      inArray(matches.guestTeamApiId, matchedIds),
    );
  }

  const filters = [homeGameFilter, dateFilter];
  if (textFilter) filters.push(textFilter);

  return getDb()
    .select({
      id: matches.id,
      kickoffDate: matches.kickoffDate,
      kickoffTime: matches.kickoffTime,
      homeName: homeTeam.name,
      guestName: guestTeam.name,
      leagueName: leagues.name,
    })
    .from(matches)
    .leftJoin(homeTeam, eq(matches.homeTeamApiId, homeTeam.apiTeamPermanentId))
    .leftJoin(guestTeam, eq(matches.guestTeamApiId, guestTeam.apiTeamPermanentId))
    .leftJoin(leagues, eq(matches.leagueId, leagues.id))
    .where(and(...filters))
    .orderBy(asc(matches.kickoffDate), asc(matches.kickoffTime))
    .limit(100);
}
