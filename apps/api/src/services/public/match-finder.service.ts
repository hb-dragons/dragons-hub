import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { leagues, matches, matchOverrides, teamEntries, teams, venues } from "@dragons/db/schema";
import { clubWeekdayName, teamDisplayName, todayInClubZone } from "@dragons/shared";
import type { ClubWeekday } from "@dragons/shared";
import { getDb } from "../../config/database";
import { getActiveSeasonId } from "../admin/season.service";
import { NO_SEASON } from "../season-scope";

/**
 * The club's games, read for the club assistant.
 *
 * Public-safe by construction: the select names only what the public site
 * shows (no internal notes, officials or sync bookkeeping), so a tool built on
 * it cannot leak an admin field by spreading a row. A match row already holds
 * the effective values of a local override (the override table only records
 * which fields were edited), so reading the row is how the public site respects
 * overrides too.
 */

type MatchSide = "home" | "away";

export interface MatchFinderQuery {
  /** First Berlin day, inclusive (YYYY-MM-DD). A date bound lifts the active-season scope. */
  dateFrom?: string;
  /** Last Berlin day, inclusive (YYYY-MM-DD). */
  dateTo?: string;
  /** One own team (`teams.apiTeamPermanentId`); absent means the whole club. */
  teamApiId?: number;
  /** Whether the own team played at home or away. */
  side?: MatchSide;
  /** Case-insensitive part of the venue name. */
  venue?: string;
  /** `played` has a final score; `upcoming` has none and is today or later. */
  status?: "played" | "upcoming";
}

interface FoundMatch {
  id: number;
  /** Berlin calendar day. */
  date: string;
  weekday: ClubWeekday | null;
  /** Berlin wall-clock kickoff, HH:MM. */
  time: string;
  home: string;
  guest: string;
  /** Where the own team played; `both` for a game between two own teams. */
  side: MatchSide | "both";
  league: string | null;
  venue: string | null;
  /** "home:guest", null until played. */
  score: string | null;
  /** The own team's result; null before the game and for a club-internal game. */
  result: "W" | "L" | null;
  cancelled: boolean;
  /** Decided at the table, not on court; it still counts in the league table. */
  forfeited: boolean;
  /** Moved away from the federation's date or time. */
  rescheduled: boolean;
}

export interface FoundMatches {
  games: FoundMatch[];
  /** Games matching the query, of which `games` holds the first `limit`. */
  total: number;
  moreResults: boolean;
}

export interface ClubRecord {
  games: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
}

const FIND_MATCHES_DEFAULT_LIMIT = 30;

const homeTeam = alias(teams, "homeTeam");
const guestTeam = alias(teams, "guestTeam");
const homeEntry = alias(teamEntries, "homeEntry");
const guestEntry = alias(teamEntries, "guestEntry");

const venueLabel = sql<string | null>`coalesce(${matches.venueNameOverride}, ${venues.name})`;

function selectGames() {
  return getDb()
    .select({
      id: matches.id,
      kickoffDate: matches.kickoffDate,
      kickoffTime: matches.kickoffTime,
      homeTeamApiId: matches.homeTeamApiId,
      guestTeamApiId: matches.guestTeamApiId,
      homeName: homeTeam.name,
      homeNameShort: homeTeam.nameShort,
      homeCustomName: homeEntry.customName,
      guestName: guestTeam.name,
      guestNameShort: guestTeam.nameShort,
      guestCustomName: guestEntry.customName,
      homeIsOwnClub: homeTeam.isOwnClub,
      guestIsOwnClub: guestTeam.isOwnClub,
      homeScore: matches.homeScore,
      guestScore: matches.guestScore,
      league: leagues.name,
      venue: venueLabel,
      isCancelled: matches.isCancelled,
      isForfeited: matches.isForfeited,
      publicComment: matches.publicComment,
      // Rows matching the WHERE before LIMIT: one query, so the total can
      // never disagree with the rows about joins or filters.
      total: sql<number>`(count(*) over ())::int`,
    })
    .from(matches)
    .innerJoin(homeTeam, eq(matches.homeTeamApiId, homeTeam.apiTeamPermanentId))
    .innerJoin(guestTeam, eq(matches.guestTeamApiId, guestTeam.apiTeamPermanentId))
    .leftJoin(leagues, eq(matches.leagueId, leagues.id))
    .leftJoin(
      homeEntry,
      and(eq(homeEntry.teamId, homeTeam.id), eq(homeEntry.seasonId, leagues.seasonRefId)),
    )
    .leftJoin(
      guestEntry,
      and(eq(guestEntry.teamId, guestTeam.id), eq(guestEntry.seasonId, leagues.seasonRefId)),
    )
    .leftJoin(venues, eq(matches.venueId, venues.id));
}

type GameRow = Awaited<ReturnType<typeof selectGames>>[number];

/** The own team's side as a SQL condition, honouring a team and a side filter. */
function ownSideCondition(side: MatchSide, teamApiId: number | undefined): SQL {
  const [column, own] =
    side === "home"
      ? [matches.homeTeamApiId, homeTeam.isOwnClub]
      : [matches.guestTeamApiId, guestTeam.isOwnClub];
  return teamApiId === undefined ? eq(own, true) : eq(column, teamApiId);
}

async function conditionsFor(q: MatchFinderQuery, now: Date): Promise<SQL[]> {
  const conditions: SQL[] = [];
  const sides: MatchSide[] = q.side ? [q.side] : ["home", "away"];
  conditions.push(or(...sides.map((s) => ownSideCondition(s, q.teamApiId)))!);

  if (q.dateFrom === undefined && q.dateTo === undefined) {
    conditions.push(eq(leagues.seasonRefId, (await getActiveSeasonId()) ?? NO_SEASON));
  }
  if (q.dateFrom) conditions.push(gte(matches.kickoffDate, q.dateFrom));
  if (q.dateTo) conditions.push(lte(matches.kickoffDate, q.dateTo));
  if (q.venue) conditions.push(ilike(venueLabel, `%${escapeLike(q.venue)}%`));
  if (q.status === "played") {
    conditions.push(isNotNull(matches.homeScore), isNotNull(matches.guestScore));
  }
  if (q.status === "upcoming") {
    conditions.push(
      or(isNull(matches.homeScore), isNull(matches.guestScore))!,
      gte(matches.kickoffDate, todayInClubZone(now)),
    );
  }
  return conditions;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** The own sides of a game a query asks about: one, or two for a club-internal game. */
function ownSides(row: GameRow, q: Pick<MatchFinderQuery, "teamApiId" | "side">): MatchSide[] {
  const isOwn = (side: MatchSide) =>
    q.teamApiId === undefined
      ? Boolean(side === "home" ? row.homeIsOwnClub : row.guestIsOwnClub)
      : (side === "home" ? row.homeTeamApiId : row.guestTeamApiId) === q.teamApiId;
  return (q.side ? [q.side] : (["home", "away"] as const)).filter(isOwn);
}

/** The own side's points first, or null before a final score. */
function scoresFor(row: GameRow, side: MatchSide): [own: number, other: number] | null {
  if (row.homeScore === null || row.guestScore === null) return null;
  return side === "home" ? [row.homeScore, row.guestScore] : [row.guestScore, row.homeScore];
}

/**
 * W or L from the own side. A level score has no result: basketball has no
 * draws, so it can only be a placeholder the federation has not finalised.
 */
function resultFor(row: GameRow, side: MatchSide): "W" | "L" | null {
  const scores = scoresFor(row, side);
  if (!scores || scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? "W" : "L";
}

/** Of `ids`, the games whose kickoff the club moved by a local override. */
async function movedMatchIds(ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const rows = await getDb()
    .selectDistinct({ matchId: matchOverrides.matchId })
    .from(matchOverrides)
    .where(
      and(
        inArray(matchOverrides.matchId, ids),
        inArray(matchOverrides.fieldName, ["kickoffDate", "kickoffTime"]),
      ),
    );
  return new Set(rows.map((r) => r.matchId));
}

/**
 * The club's games for a query, oldest first, or newest first for played games
 * so that a cut-off list keeps the latest results. At most `limit` rows come
 * back; `total` and `moreResults` say what was left out.
 */
export async function findClubMatches(
  q: MatchFinderQuery,
  now: Date = new Date(),
  limit: number = FIND_MATCHES_DEFAULT_LIMIT,
): Promise<FoundMatches> {
  const where = and(...(await conditionsFor(q, now)));
  const order = q.status === "played" ? desc : asc;

  const rows = await selectGames()
    .where(where)
    .orderBy(order(matches.kickoffDate), order(matches.kickoffTime), asc(matches.id))
    .limit(limit);
  const moved = await movedMatchIds(rows.map((r) => r.id));
  const total = rows[0]?.total ?? 0;

  const games = rows.map((row): FoundMatch => {
    const sides = ownSides(row, q);
    const side = sides.length === 2 ? "both" : sides[0]!;
    return {
      id: row.id,
      date: row.kickoffDate,
      weekday: clubWeekdayName(row.kickoffDate),
      time: row.kickoffTime.slice(0, 5),
      home: teamDisplayName({ name: row.homeName, nameShort: row.homeNameShort, customName: row.homeCustomName }),
      guest: teamDisplayName({ name: row.guestName, nameShort: row.guestNameShort, customName: row.guestCustomName }),
      side,
      league: row.league,
      venue: row.venue,
      score: row.homeScore === null || row.guestScore === null ? null : `${row.homeScore}:${row.guestScore}`,
      result: side === "both" ? null : resultFor(row, side),
      cancelled: row.isCancelled,
      forfeited: row.isForfeited,
      // The public site greys out a game whose comment says "verlegt"; a local
      // kickoff override is the same fact recorded by the club itself.
      rescheduled: moved.has(row.id) || Boolean(row.publicComment?.includes("verlegt")),
    };
  });
  return { games, total, moreResults: total > games.length };
}

/**
 * Wins, losses and points over the played, non-cancelled games of a query,
 * counted on the server so the model never adds up a list itself. Forfeits
 * count as the league table counts them; a level score does not count. A game
 * between two own teams counts once per own side the query covers: for the
 * whole club it is one win and one loss.
 */
export async function getClubRecord(
  q: Omit<MatchFinderQuery, "status">,
  now: Date = new Date(),
): Promise<ClubRecord> {
  const conditions = await conditionsFor({ ...q, status: "played" }, now);
  const rows = await selectGames().where(and(...conditions, eq(matches.isCancelled, false)));

  const record: ClubRecord = { games: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 };
  for (const row of rows) {
    for (const side of ownSides(row, q)) {
      const result = resultFor(row, side);
      if (!result) continue;
      const [own, other] = scoresFor(row, side)!;
      record.games++;
      if (result === "W") record.wins++;
      else record.losses++;
      record.pointsFor += own;
      record.pointsAgainst += other;
    }
  }
  return record;
}

interface TeamForm {
  /** The latest results, newest first. */
  last: FoundMatch[];
  /** The run of equal results ending with the latest one; null before any result. */
  streak: { result: "W" | "L"; games: number } | null;
}

const FORM_GAMES = 5;
/** How far back a streak is counted; a season has fewer games than this. */
const STREAK_LOOKBACK = 60;

/** A club team's recent results and current streak in the active season. */
export async function getTeamForm(teamApiId: number, now: Date = new Date()): Promise<TeamForm> {
  const { games } = await findClubMatches({ teamApiId, status: "played" }, now, STREAK_LOOKBACK);
  const decided = games.filter((g) => g.result !== null);
  const first = decided[0]?.result;
  if (!first) return { last: [], streak: null };
  const run = decided.findIndex((g) => g.result !== first);
  return {
    last: decided.slice(0, FORM_GAMES),
    streak: { result: first, games: run === -1 ? decided.length : run },
  };
}
