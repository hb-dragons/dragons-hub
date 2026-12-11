import { and, asc, eq, gte, ilike, inArray, lte, or } from "drizzle-orm";
import {
  leagues,
  matches,
  staffPeople,
  standings,
  teamEntries,
  teams,
  teamStaff,
  venueHallTimes,
  venues,
} from "@dragons/db/schema";
import {
  clubDayAnchor,
  clubWeekdayName,
  plusDaysInClubZone,
  teamDisplayName,
  todayInClubZone,
} from "@dragons/shared";
import type { ClubWeekday, TeamStaffRole } from "@dragons/shared";
import { getDb } from "../../config/database";
import { getActiveSeasonId } from "../admin/season.service";
import { withActiveSeason } from "../season-scope";

/**
 * Club facts for the assistant besides game lists: venues, hall times, team
 * staff and league tables. Each read selects its output columns by name, so a
 * contact field or a sync column cannot reach the model by a later spread.
 */

/* ------------------------------------------------------------------ venues */

interface VenueInfo {
  name: string;
  address: string | null;
  mapUrl: string;
}

const VENUE_MATCH_LIMIT = 5;

/**
 * A venue by the club game played in it, or by part of its name. A game id of
 * two other clubs finds nothing: the assistant only answers about this club.
 */
export async function findVenues(q: { matchId?: number; name?: string }): Promise<VenueInfo[]> {
  const select = getDb()
    .select({
      name: venues.name,
      street: venues.street,
      postalCode: venues.postalCode,
      city: venues.city,
      latitude: venues.latitude,
      longitude: venues.longitude,
    })
    .from(venues);

  let rows: Awaited<typeof select>;
  if (q.matchId !== undefined) {
    const homeTeam = teams;
    rows = await select
      .innerJoin(matches, eq(matches.venueId, venues.id))
      .innerJoin(
        homeTeam,
        or(
          eq(matches.homeTeamApiId, homeTeam.apiTeamPermanentId),
          eq(matches.guestTeamApiId, homeTeam.apiTeamPermanentId),
        ),
      )
      .where(and(eq(matches.id, q.matchId), eq(homeTeam.isOwnClub, true)))
      .limit(1);
  } else if (q.name) {
    rows = await select
      .where(ilike(venues.name, `%${escapeLike(q.name)}%`))
      .orderBy(asc(venues.name))
      .limit(VENUE_MATCH_LIMIT);
  } else {
    rows = [];
  }

  return rows.map((v) => {
    const address = formatAddress(v);
    const query =
      v.latitude && v.longitude
        ? `${v.latitude},${v.longitude}`
        : encodeURIComponent(address ?? v.name);
    return { name: v.name, address, mapUrl: `https://www.google.com/maps/search/?api=1&query=${query}` };
  });
}

function formatAddress(v: { street: string | null; postalCode: string | null; city: string | null }) {
  const place = [v.postalCode, v.city].filter(Boolean).join(" ");
  return [v.street, place].filter(Boolean).join(", ") || null;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/* -------------------------------------------------------------- hall times */

interface HallDay {
  date: string;
  weekday: ClubWeekday | null;
  from: string | null;
  to: string | null;
  /** The city closed the hall that day; `note` usually says why. */
  closed: boolean;
  note: string | null;
}

interface HallTimes {
  from: string;
  to: string;
  halls: { venue: string; days: HallDay[] }[];
  moreResults: boolean;
}

const HALL_DAYS_DEFAULT_SPAN = 14;
const HALL_DAYS_LIMIT = 40;

/**
 * The windows the club holds its halls (Anlage T), per venue and day. A team
 * resolves to the halls of its home games this season. Hall times say when a
 * hall is the club's, not which team trains in it.
 */
export async function getHallTimes(
  q: { venue?: string; teamApiId?: number; dateFrom?: string; dateTo?: string },
  now: Date = new Date(),
  limit: number = HALL_DAYS_LIMIT,
): Promise<HallTimes> {
  const from = q.dateFrom ?? todayInClubZone(now);
  const to = q.dateTo ?? plusDaysInClubZone(HALL_DAYS_DEFAULT_SPAN - 1, clubDayAnchor(from));

  const conditions = [gte(venueHallTimes.date, from), lte(venueHallTimes.date, to)];
  if (q.venue) conditions.push(ilike(venues.name, `%${escapeLike(q.venue)}%`));
  if (q.teamApiId !== undefined) {
    const venueIds = await homeVenueIds(q.teamApiId);
    if (venueIds.length === 0) return { from, to, halls: [], moreResults: false };
    conditions.push(inArray(venueHallTimes.venueId, venueIds));
  }

  const rows = await getDb()
    .select({
      venue: venues.name,
      date: venueHallTimes.date,
      startTime: venueHallTimes.startTime,
      endTime: venueHallTimes.endTime,
      kind: venueHallTimes.kind,
      note: venueHallTimes.note,
    })
    .from(venueHallTimes)
    .innerJoin(venues, eq(venueHallTimes.venueId, venues.id))
    .where(and(...conditions))
    .orderBy(asc(venues.name), asc(venueHallTimes.date))
    .limit(limit + 1);

  const halls = new Map<string, HallDay[]>();
  for (const r of rows.slice(0, limit)) {
    const days = halls.get(r.venue) ?? [];
    days.push({
      date: r.date,
      weekday: clubWeekdayName(r.date),
      from: r.startTime?.slice(0, 5) ?? null,
      to: r.endTime?.slice(0, 5) ?? null,
      closed: r.kind === "closed",
      note: r.note,
    });
    halls.set(r.venue, days);
  }
  return {
    from,
    to,
    halls: [...halls].map(([venue, days]) => ({ venue, days })),
    moreResults: rows.length > limit,
  };
}

/** Venues a team played or plays its home games in during the active season. */
async function homeVenueIds(teamApiId: number): Promise<number[]> {
  const seasonId = await getActiveSeasonId();
  if (seasonId === null) return [];
  const rows = await getDb()
    .selectDistinct({ venueId: matches.venueId })
    .from(matches)
    .innerJoin(leagues, eq(matches.leagueId, leagues.id))
    .where(and(eq(matches.homeTeamApiId, teamApiId), eq(leagues.seasonRefId, seasonId)));
  return rows.flatMap((r) => (r.venueId === null ? [] : [r.venueId]));
}

/* ------------------------------------------------------------------- staff */

interface StaffMember {
  name: string;
  role: TeamStaffRole;
  licence: string | null;
}

const ROLE_RANK: Record<TeamStaffRole, number> = { trainer: 0, co_trainer: 1 };

/**
 * A team's coaches this season, with what its public team page shows: name,
 * role and licence. Phone and email are never selected.
 */
export async function getTeamStaff(teamApiId: number): Promise<StaffMember[]> {
  return withActiveSeason(async (seasonId) => {
    const rows = await getDb()
      .select({
        firstName: staffPeople.firstName,
        lastName: staffPeople.lastName,
        role: teamStaff.role,
        licence: staffPeople.licence,
      })
      .from(teamStaff)
      .innerJoin(staffPeople, eq(teamStaff.personId, staffPeople.id))
      .innerJoin(teamEntries, eq(teamStaff.teamEntryId, teamEntries.id))
      .innerJoin(teams, eq(teamEntries.teamId, teams.id))
      .where(and(eq(teams.apiTeamPermanentId, teamApiId), eq(teamEntries.seasonId, seasonId)));
    return rows
      .sort(
        (a, b) =>
          ROLE_RANK[a.role] - ROLE_RANK[b.role] ||
          a.lastName.localeCompare(b.lastName) ||
          a.firstName.localeCompare(b.firstName),
      )
      .map((r) => ({ name: `${r.firstName} ${r.lastName}`, role: r.role, licence: r.licence }));
  }, []);
}

/* --------------------------------------------------------------- standings */

interface LeagueTable {
  league: string;
  table: {
    position: number;
    team: string;
    games: number;
    wins: number;
    losses: number;
    points: number;
    ownTeam: boolean;
  }[];
}

/**
 * The table of the league a club team plays in this season, or null when it
 * has none. Names follow the public site: a club team's season name first.
 */
export async function getTeamLeagueTable(teamApiId: number): Promise<LeagueTable | null> {
  return withActiveSeason(async (seasonId) => {
    const [own] = await getDb()
      .select({ leagueId: teamEntries.leagueId, league: leagues.name })
      .from(teamEntries)
      .innerJoin(teams, eq(teamEntries.teamId, teams.id))
      .innerJoin(leagues, eq(teamEntries.leagueId, leagues.id))
      .where(and(eq(teams.apiTeamPermanentId, teamApiId), eq(teamEntries.seasonId, seasonId)))
      .limit(1);
    if (!own?.leagueId) return null;

    const rows = await getDb()
      .select({
        position: standings.position,
        name: teams.name,
        nameShort: teams.nameShort,
        customName: teamEntries.customName,
        isOwnClub: teams.isOwnClub,
        played: standings.played,
        won: standings.won,
        lost: standings.lost,
        points: standings.leaguePoints,
      })
      .from(standings)
      .innerJoin(teams, eq(standings.teamApiId, teams.apiTeamPermanentId))
      .leftJoin(
        teamEntries,
        and(eq(teamEntries.teamId, teams.id), eq(teamEntries.seasonId, seasonId)),
      )
      .where(eq(standings.leagueId, own.leagueId))
      .orderBy(asc(standings.position));

    return {
      league: own.league,
      table: rows.map((r) => ({
        position: r.position,
        team: teamDisplayName(r),
        games: r.played,
        wins: r.won,
        losses: r.lost,
        points: r.points,
        ownTeam: r.isOwnClub ?? false,
      })),
    };
  }, null);
}
