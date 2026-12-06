import { getDb } from "../../config/database";
import type { Database } from "@dragons/db";
import {
  matches,
  teams,
  leagues,
  venues,
  matchOverrides,
  matchRemoteVersions,
  matchReferees,
  referees,
  refereeRoles,
  refereeAssignmentIntents,
  matchChanges,
  teamEntries,
  user,
} from "@dragons/db/schema";
import { eq, sql, and, or, inArray, gte, lte, asc, desc, isNull, isNotNull, ne } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { computeDiffs } from "./match-diff.service";
import { officialVenueFromSnapshot } from "../sync/official-venue";
import type {
  OverrideInfo,
  MatchListItem,
  GamePlanItem,
  GamePlanGhostItem,
  MatchDetail,
  MatchDetailResponse,
  MatchChangeHistoryItem,
  RefereeSlotInfo,
  PublicMatchDetail,
  MatchHallCoverage,
} from "@dragons/shared";
import { loadHomeGameDays } from "../hall-times/hall-occupancy.service";

export type TransactionClient = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface MatchListParams {
  limit: number;
  offset: number;
  leagueId?: number;
  dateFrom?: string;
  dateTo?: string;
  sort?: "asc" | "desc";
  hasScore?: boolean;
  teamApiId?: number;
  /** Squad ids (`apiTeamPermanentId`) OR-ed together; empty means no filter. */
  teamApiIds?: number[];
  opponentApiId?: number;
  excludeInactive?: boolean;
  seasonId?: number;
}

export interface MatchUpdateData {
  kickoffDate?: string | null;
  kickoffTime?: string | null;
  // null = "clear the override"; the service resolves that to false, since the
  // columns themselves are NOT NULL.
  isForfeited?: boolean | null;
  isCancelled?: boolean | null;
  homeScore?: number | null;
  guestScore?: number | null;
  homeHalftimeScore?: number | null;
  guestHalftimeScore?: number | null;
  homeQ1?: number | null;
  guestQ1?: number | null;
  homeQ2?: number | null;
  guestQ2?: number | null;
  homeQ3?: number | null;
  guestQ3?: number | null;
  homeQ4?: number | null;
  guestQ4?: number | null;
  homeQ5?: number | null;
  guestQ5?: number | null;
  homeQ6?: number | null;
  guestQ6?: number | null;
  homeQ7?: number | null;
  guestQ7?: number | null;
  homeQ8?: number | null;
  guestQ8?: number | null;
  homeOt1?: number | null;
  guestOt1?: number | null;
  homeOt2?: number | null;
  guestOt2?: number | null;
  venueId?: number | null;
  venueNameOverride?: string | null;
  anschreiber?: string | null;
  zeitnehmer?: string | null;
  shotclock?: string | null;
  internalNotes?: string | null;
  publicComment?: string | null;
  changeReason?: string;
}

const homeTeam = alias(teams, "homeTeam");
const guestTeam = alias(teams, "guestTeam");
// customName/badgeColor live on team_entries now, scoped to each match's own
// season (matches.leagueId -> leagues.seasonRefId). One aliased entry per
// side, joined after leagues so the ON clause can reference its seasonRefId.
const homeEntry = alias(teamEntries, "homeEntry");
const guestEntry = alias(teamEntries, "guestEntry");

/**
 * Build the standard match-with-joins select query.
 * Accepts an optional client parameter (Database or TransactionClient); defaults to `getDb()`.
 */
export function queryMatchWithJoins(client: Database | TransactionClient = getDb()) {
  return client
    .select({
      id: matches.id,
      apiMatchId: matches.apiMatchId,
      matchNo: matches.matchNo,
      matchDay: matches.matchDay,
      kickoffDate: matches.kickoffDate,
      kickoffTime: matches.kickoffTime,
      homeTeamApiId: matches.homeTeamApiId,
      homeTeamName: homeTeam.name,
      homeTeamNameShort: homeTeam.nameShort,
      homeTeamCustomName: homeEntry.customName,
      homeClubId: homeTeam.clubId,
      guestTeamApiId: matches.guestTeamApiId,
      guestTeamName: guestTeam.name,
      guestTeamNameShort: guestTeam.nameShort,
      guestTeamCustomName: guestEntry.customName,
      guestClubId: guestTeam.clubId,
      homeIsOwnClub: homeTeam.isOwnClub,
      guestIsOwnClub: guestTeam.isOwnClub,
      homeBadgeColor: homeEntry.badgeColor,
      guestBadgeColor: guestEntry.badgeColor,
      homeScore: matches.homeScore,
      guestScore: matches.guestScore,
      leagueId: matches.leagueId,
      leagueName: leagues.name,
      venueId: matches.venueId,
      venueName: venues.name,
      venueStreet: venues.street,
      venuePostalCode: venues.postalCode,
      venueCity: venues.city,
      venueNameOverride: matches.venueNameOverride,
      isConfirmed: matches.isConfirmed,
      isForfeited: matches.isForfeited,
      isCancelled: matches.isCancelled,
      currentLocalVersion: matches.currentLocalVersion,
      currentRemoteVersion: matches.currentRemoteVersion,
      homeHalftimeScore: matches.homeHalftimeScore,
      guestHalftimeScore: matches.guestHalftimeScore,
      periodFormat: matches.periodFormat,
      homeQ1: matches.homeQ1,
      guestQ1: matches.guestQ1,
      homeQ2: matches.homeQ2,
      guestQ2: matches.guestQ2,
      homeQ3: matches.homeQ3,
      guestQ3: matches.guestQ3,
      homeQ4: matches.homeQ4,
      guestQ4: matches.guestQ4,
      homeQ5: matches.homeQ5,
      guestQ5: matches.guestQ5,
      homeQ6: matches.homeQ6,
      guestQ6: matches.guestQ6,
      homeQ7: matches.homeQ7,
      guestQ7: matches.guestQ7,
      homeQ8: matches.homeQ8,
      guestQ8: matches.guestQ8,
      homeOt1: matches.homeOt1,
      guestOt1: matches.guestOt1,
      homeOt2: matches.homeOt2,
      guestOt2: matches.guestOt2,
      anschreiber: matches.anschreiber,
      zeitnehmer: matches.zeitnehmer,
      shotclock: matches.shotclock,
      internalNotes: matches.internalNotes,
      publicComment: matches.publicComment,
      sr1Open: matches.sr1Open,
      sr2Open: matches.sr2Open,
      sr3Open: matches.sr3Open,
      lastRemoteSync: matches.lastRemoteSync,
      createdAt: matches.createdAt,
      updatedAt: matches.updatedAt,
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

/** Row type returned by queryMatchWithJoins */
export type MatchRow = Awaited<ReturnType<typeof queryMatchWithJoins>>[number];

export async function loadOverrides(matchId: number, client: Database | TransactionClient = getDb()) {
  return client
    .select({
      fieldName: matchOverrides.fieldName,
      reason: matchOverrides.reason,
      changedBy: matchOverrides.changedBy,
      createdAt: matchOverrides.createdAt,
    })
    .from(matchOverrides)
    .where(eq(matchOverrides.matchId, matchId));
}

export async function loadRemoteSnapshot(
  client: Database | TransactionClient,
  matchId: number,
  remoteVersion: number,
): Promise<Record<string, unknown> | null> {
  if (remoteVersion <= 0) return null;
  const [latestRemote] = await client
    .select({ snapshot: matchRemoteVersions.snapshot })
    .from(matchRemoteVersions)
    .where(
      and(
        eq(matchRemoteVersions.matchId, matchId),
        eq(matchRemoteVersions.versionNumber, remoteVersion),
      ),
    )
    .limit(1);
  return (latestRemote?.snapshot as unknown as Record<string, unknown>) ?? null;
}

/**
 * The venue the federation has on record for a match (`venues.id`), `null` for
 * "no venue", `undefined` when the snapshot cannot say. See
 * `officialVenueFromSnapshot` for the three cases.
 */
export async function loadOfficialVenueId(
  client: Database | TransactionClient,
  snapshot: Record<string, unknown> | null,
): Promise<number | null | undefined> {
  const apiId = snapshot && !("venueId" in snapshot) ? snapshot.venueApiId : null;
  let mapped: number | undefined;
  if (typeof apiId === "number") {
    const [venue] = await client
      .select({ id: venues.id })
      .from(venues)
      .where(eq(venues.apiId, apiId))
      .limit(1);
    mapped = venue?.id;
  }
  return officialVenueFromSnapshot(snapshot, () => mapped);
}

export function rowToListItem(
  row: MatchRow,
  overriddenFields: string[],
): MatchListItem {
  return {
    id: row.id,
    apiMatchId: row.apiMatchId,
    matchNo: row.matchNo,
    matchDay: row.matchDay,
    kickoffDate: row.kickoffDate,
    kickoffTime: row.kickoffTime,
    homeTeamApiId: row.homeTeamApiId,
    homeTeamName: row.homeTeamName,
    homeTeamNameShort: row.homeTeamNameShort,
    homeTeamCustomName: row.homeTeamCustomName,
    homeClubId: row.homeClubId,
    guestTeamApiId: row.guestTeamApiId,
    guestTeamName: row.guestTeamName,
    guestTeamNameShort: row.guestTeamNameShort,
    guestTeamCustomName: row.guestTeamCustomName,
    guestClubId: row.guestClubId,
    homeIsOwnClub: row.homeIsOwnClub ?? false,
    guestIsOwnClub: row.guestIsOwnClub ?? false,
    homeBadgeColor: row.homeBadgeColor,
    guestBadgeColor: row.guestBadgeColor,
    homeScore: row.homeScore,
    guestScore: row.guestScore,
    leagueId: row.leagueId,
    leagueName: row.leagueName,
    venueId: row.venueId,
    venueName: row.venueName,
    venueStreet: row.venueStreet,
    venuePostalCode: row.venuePostalCode,
    venueCity: row.venueCity,
    venueNameOverride: row.venueNameOverride,
    isConfirmed: row.isConfirmed,
    isForfeited: row.isForfeited,
    isCancelled: row.isCancelled,
    anschreiber: row.anschreiber,
    zeitnehmer: row.zeitnehmer,
    shotclock: row.shotclock,
    publicComment: row.publicComment,
    hasLocalChanges: row.currentLocalVersion > 0,
    overriddenFields,
    hallCoverage: null,
  };
}

export function rowToDetail(
  row: MatchRow,
  overriddenFields: string[],
  overrides: OverrideInfo[],
): MatchDetail {
  return {
    ...rowToListItem(row, overriddenFields),
    homeHalftimeScore: row.homeHalftimeScore,
    guestHalftimeScore: row.guestHalftimeScore,
    periodFormat: row.periodFormat,
    homeQ1: row.homeQ1,
    guestQ1: row.guestQ1,
    homeQ2: row.homeQ2,
    guestQ2: row.guestQ2,
    homeQ3: row.homeQ3,
    guestQ3: row.guestQ3,
    homeQ4: row.homeQ4,
    guestQ4: row.guestQ4,
    homeQ5: row.homeQ5,
    guestQ5: row.guestQ5,
    homeQ6: row.homeQ6,
    guestQ6: row.guestQ6,
    homeQ7: row.homeQ7,
    guestQ7: row.guestQ7,
    homeQ8: row.homeQ8,
    guestQ8: row.guestQ8,
    homeOt1: row.homeOt1,
    guestOt1: row.guestOt1,
    homeOt2: row.homeOt2,
    guestOt2: row.guestOt2,
    internalNotes: row.internalNotes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    overrides,
  };
}

export function rowToPublicDetail(row: MatchRow): PublicMatchDetail {
  return {
    ...rowToListItem(row, []),
    homeHalftimeScore: row.homeHalftimeScore,
    guestHalftimeScore: row.guestHalftimeScore,
    periodFormat: row.periodFormat,
    homeQ1: row.homeQ1, guestQ1: row.guestQ1,
    homeQ2: row.homeQ2, guestQ2: row.guestQ2,
    homeQ3: row.homeQ3, guestQ3: row.guestQ3,
    homeQ4: row.homeQ4, guestQ4: row.guestQ4,
    homeQ5: row.homeQ5, guestQ5: row.guestQ5,
    homeQ6: row.homeQ6, guestQ6: row.guestQ6,
    homeQ7: row.homeQ7, guestQ7: row.guestQ7,
    homeQ8: row.homeQ8, guestQ8: row.guestQ8,
    homeOt1: row.homeOt1, guestOt1: row.guestOt1,
    homeOt2: row.homeOt2, guestOt2: row.guestOt2,
  };
}

export async function getPublicMatchDetail(id: number): Promise<PublicMatchDetail | null> {
  const [row] = await queryMatchWithJoins()
    .where(eq(matches.id, id))
    .limit(1);
  if (!row) return null;
  if (!row.homeIsOwnClub && !row.guestIsOwnClub) return null;
  return rowToPublicDetail(row);
}

/**
 * Shared tail pattern for building a MatchDetailResponse from a match ID.
 * Used by both updateMatchLocal and releaseOverride after their mutations.
 * Hall coverage stays null: it reads through its own connection, which would
 * wait on the open transaction these callers pass in. Callers outside a
 * transaction attach it with `withHallCoverage`.
 */
export async function buildDetailResponse(
  client: Database | TransactionClient,
  matchId: number,
): Promise<MatchDetailResponse | null> {
  const [row] = await queryMatchWithJoins(client)
    .where(eq(matches.id, matchId))
    .limit(1);

  /* v8 ignore next -- defensive: row was just locked in same transaction */
  if (!row) return null;

  const rawOverrides = await loadOverrides(matchId, client);
  const overriddenFields = rawOverrides.map((o) => o.fieldName);
  const overrides: OverrideInfo[] = rawOverrides.map((o) => ({
    ...o,
    createdAt: o.createdAt.toISOString(),
  }));
  const remoteSnapshot = await loadRemoteSnapshot(client, matchId, row.currentRemoteVersion);

  // The diff's venue row compares against the federation's venue. The joined
  // `venueName` is only that while `venueId` is not overridden.
  let officialVenueName: string | null | undefined;
  if (overriddenFields.includes("venueId")) {
    const officialVenueId = await loadOfficialVenueId(client, remoteSnapshot);
    if (officialVenueId === null) {
      officialVenueName = null;
    } else if (officialVenueId !== undefined) {
      const [venue] = await client
        .select({ name: venues.name })
        .from(venues)
        .where(eq(venues.id, officialVenueId))
        .limit(1);
      officialVenueName = venue?.name ?? null;
    }
  }

  // Load referee assignments for this match
  const refAssignments = await client
    .select({
      slotNumber: matchReferees.slotNumber,
      refereeId: matchReferees.refereeId,
      roleId: matchReferees.roleId,
      roleName: refereeRoles.name,
      roleShortName: refereeRoles.shortName,
      firstName: referees.firstName,
      lastName: referees.lastName,
    })
    .from(matchReferees)
    .innerJoin(referees, eq(matchReferees.refereeId, referees.id))
    .innerJoin(refereeRoles, eq(matchReferees.roleId, refereeRoles.id))
    // Tombstoned rows (issue #105) are history, not assignments.
    .where(and(eq(matchReferees.matchId, matchId), isNull(matchReferees.removedAt)));

  // Load intents for this match
  const intentsRows = await client
    .select({
      refereeId: refereeAssignmentIntents.refereeId,
      slotNumber: refereeAssignmentIntents.slotNumber,
      clickedAt: refereeAssignmentIntents.clickedAt,
      confirmedBySyncAt: refereeAssignmentIntents.confirmedBySyncAt,
      firstName: referees.firstName,
      lastName: referees.lastName,
    })
    .from(refereeAssignmentIntents)
    .innerJoin(referees, eq(refereeAssignmentIntents.refereeId, referees.id))
    .where(eq(refereeAssignmentIntents.matchId, matchId));

  // Build referee slots array
  const refereeSlots: RefereeSlotInfo[] = [1, 2, 3].map((slotNumber): RefereeSlotInfo => {
    const slotKey = `sr${slotNumber}Open` as keyof typeof row;
    const openFlag = (row[slotKey] as boolean) ?? false;

    // Find the assignment for this slot by its real slotNumber — assignments
    // can be non-contiguous (e.g. only slot 2 filled) and come back unordered.
    const assignment = refAssignments.find((a) => a.slotNumber === slotNumber) ?? null;

    // Find intent for this slot
    const intentRow = intentsRows.find((i) => i.slotNumber === slotNumber) ?? null;

    const intent = intentRow
      ? {
          refereeId: intentRow.refereeId,
          refereeFirstName: intentRow.firstName,
          refereeLastName: intentRow.lastName,
          clickedAt: intentRow.clickedAt.toISOString(),
          confirmedBySyncAt: intentRow.confirmedBySyncAt?.toISOString() ?? null,
        }
      : null;

    // A live match_referees row is positive evidence somebody holds the slot:
    // the sync tombstones it as soon as a complete fetch stops reporting that
    // referee (issue #105). matches.srNOpen only mirrors the federation's
    // `offenAngeboten` flag, which can lag, so the assignment wins and the
    // "open AND assigned" contradiction never reaches a caller.
    if (assignment) {
      return {
        slotNumber,
        isOpen: false,
        referee: {
          id: assignment.refereeId,
          firstName: assignment.firstName,
          lastName: assignment.lastName,
        },
        role: {
          id: assignment.roleId,
          name: assignment.roleName,
          shortName: assignment.roleShortName,
        },
        intent,
      };
    }

    return openFlag
      ? { slotNumber, isOpen: true, referee: null, role: null, intent }
      : { slotNumber, isOpen: false, referee: null, role: null, intent };
  });

  return {
    match: { ...rowToDetail(row, overriddenFields, overrides), refereeSlots },
    diffs: computeDiffs(row, overriddenFields, remoteSnapshot, officialVenueName),
  };
}

async function loadOwnTeamIds(): Promise<number[]> {
  const ownTeams = await getDb()
    .select({ apiTeamPermanentId: teams.apiTeamPermanentId })
    .from(teams)
    .where(eq(teams.isOwnClub, true));
  return ownTeams.map((t) => t.apiTeamPermanentId);
}

/**
 * Every list filter except the date range. The season filter references
 * `leagues.season_ref_id`, so the query these feed must join `leagues`.
 */
function listFilterConditions(ownTeamIds: number[], params: MatchListParams): SQL[] {
  const { leagueId, hasScore, teamApiId, teamApiIds, opponentApiId, excludeInactive, seasonId } = params;

  const conditions: SQL[] = [
    or(
      inArray(matches.homeTeamApiId, ownTeamIds),
      inArray(matches.guestTeamApiId, ownTeamIds),
    )!,
  ];

  if (leagueId) {
    conditions.push(eq(matches.leagueId, leagueId));
  }
  if (teamApiId) {
    conditions.push(
      or(
        eq(matches.homeTeamApiId, teamApiId),
        eq(matches.guestTeamApiId, teamApiId),
      )!,
    );
  }
  if (teamApiIds && teamApiIds.length > 0) {
    conditions.push(
      or(
        inArray(matches.homeTeamApiId, teamApiIds),
        inArray(matches.guestTeamApiId, teamApiIds),
      )!,
    );
  }
  if (opponentApiId) {
    conditions.push(
      or(
        eq(matches.homeTeamApiId, opponentApiId),
        eq(matches.guestTeamApiId, opponentApiId),
      )!,
    );
  }
  if (hasScore === true) {
    conditions.push(isNotNull(matches.homeScore));
    conditions.push(isNotNull(matches.guestScore));
  }
  if (hasScore === false) {
    conditions.push(
      or(isNull(matches.homeScore), isNull(matches.guestScore))!,
    );
  }
  if (excludeInactive) {
    // The columns are NOT NULL (migration 0042), so a plain `= false` covers
    // every row; the old `OR is_forfeited IS NULL` existed only because NULL
    // rows would otherwise have been dropped by the equality test.
    conditions.push(eq(matches.isForfeited, false));
    conditions.push(eq(matches.isCancelled, false));
  }
  if (seasonId !== undefined) {
    conditions.push(eq(leagues.seasonRefId, seasonId));
  }
  return conditions;
}

export async function getOwnClubMatches(params: MatchListParams) {
  const { limit, offset, dateFrom, dateTo, sort = "asc", seasonId } = params;

  const ownTeamIds = await loadOwnTeamIds();

  if (ownTeamIds.length === 0) {
    return { items: [], total: 0, limit, offset, hasMore: false };
  }

  const conditions = listFilterConditions(ownTeamIds, params);
  if (dateFrom) {
    conditions.push(gte(matches.kickoffDate, dateFrom));
  }
  if (dateTo) {
    conditions.push(lte(matches.kickoffDate, dateTo));
  }

  const whereClause = conditions.length === 1 ? conditions[0]! : and(...conditions)!;

  const orderDirection = sort === "desc" ? desc : asc;

  const [rows, countResult] = await Promise.all([
    queryMatchWithJoins()
      .where(whereClause)
      .orderBy(orderDirection(matches.kickoffDate), orderDirection(matches.kickoffTime))
      .limit(limit)
      .offset(offset),
    // When filtering by season, the WHERE clause references leagues.season_ref_id,
    // so the count query must include the leagues join (via queryMatchWithJoins).
    seasonId !== undefined
      ? getDb()
          .select({ count: sql<number>`count(*)::int` })
          .from(matches)
          .leftJoin(leagues, eq(matches.leagueId, leagues.id))
          .where(whereClause)
      : getDb()
          .select({ count: sql<number>`count(*)::int` })
          .from(matches)
          .where(whereClause),
  ]);

  const total = countResult[0]?.count ?? 0;

  // Load overrides for all matches in one query
  const matchIds = rows.map((r) => r.id);
  const allOverrides = matchIds.length > 0
    ? await getDb()
        .select({ matchId: matchOverrides.matchId, fieldName: matchOverrides.fieldName })
        .from(matchOverrides)
        .where(inArray(matchOverrides.matchId, matchIds))
    : [];

  const overridesByMatch = new Map<number, string[]>();
  for (const o of allOverrides) {
    const existing = overridesByMatch.get(o.matchId) ?? [];
    existing.push(o.fieldName);
    overridesByMatch.set(o.matchId, existing);
  }

  const coverageByMatch = await hallCoverageByMatch(matchIds);

  const items: MatchListItem[] = rows.map((row) => ({
    ...rowToListItem(row, overridesByMatch.get(row.id) ?? []),
    hallCoverage: coverageByMatch.get(row.id) ?? null,
  }));

  return { items, total, limit, offset, hasMore: offset + items.length < total };
}

/**
 * Snapshots carry the federation's time string, which may lack seconds; the
 * `time` column always has them. Ghost and real rows sort against each other,
 * so the ghost uses the column's shape.
 */
function asTimeColumn(time: string): string {
  return time.length === 5 ? `${time}:00` : time;
}

/**
 * Ghost entries (see CONTEXT.md) for the admin game plan: one per game whose
 * kickoff date override moved it off the day the federation currently
 * publishes. The date range applies to that official day; every other list
 * filter applies exactly as it does to the real game. Cancelled and forfeited
 * games get none. Not paginated — the result is bounded by the day-moved games
 * the filters admit, which are few.
 */
async function getGhostEntries(
  ownTeamIds: number[],
  params: MatchListParams,
): Promise<GamePlanGhostItem[]> {
  const officialDate = sql<string>`(${matchRemoteVersions.snapshot}->>'kickoffDate')`;
  const officialTime = sql<string>`(${matchRemoteVersions.snapshot}->>'kickoffTime')`;

  const conditions = listFilterConditions(ownTeamIds, params);
  conditions.push(eq(matches.isCancelled, false));
  conditions.push(eq(matches.isForfeited, false));
  // Both sides are YYYY-MM-DD text, so text comparison is date comparison.
  conditions.push(ne(sql`${matches.kickoffDate}::text`, officialDate));
  // A snapshot without an official time names no kickoff to mark.
  conditions.push(isNotNull(officialTime));
  if (params.dateFrom) {
    conditions.push(gte(officialDate, params.dateFrom));
  }
  if (params.dateTo) {
    conditions.push(lte(officialDate, params.dateTo));
  }

  const candidates = await getDb()
    .select({
      id: matches.id,
      officialDate,
      officialTime,
      reason: matchOverrides.reason,
      authorName: user.name,
    })
    .from(matches)
    .innerJoin(
      matchOverrides,
      and(eq(matchOverrides.matchId, matches.id), eq(matchOverrides.fieldName, "kickoffDate")),
    )
    // The latest snapshot is the federation's current value; a sync that
    // publishes the override's value releases the override with it.
    .innerJoin(
      matchRemoteVersions,
      and(
        eq(matchRemoteVersions.matchId, matches.id),
        eq(matchRemoteVersions.versionNumber, matches.currentRemoteVersion),
      ),
    )
    .leftJoin(leagues, eq(matches.leagueId, leagues.id))
    // changedBy holds the account id; a deleted account or the route's
    // "unknown" placeholder finds no row and leaves the author unnamed.
    .leftJoin(user, eq(user.id, matchOverrides.changedBy))
    .where(and(...conditions));

  if (candidates.length === 0) return [];

  const official = new Map(candidates.map((c) => [c.id, c]));
  const rows = await queryMatchWithJoins().where(inArray(matches.id, [...official.keys()]));

  return rows.map((row) => {
    const o = official.get(row.id)!;
    return {
      ...rowToListItem(row, []),
      kind: "ghost",
      kickoffDate: o.officialDate,
      kickoffTime: asTimeColumn(o.officialTime),
      effectiveKickoffDate: row.kickoffDate,
      effectiveKickoffTime: row.kickoffTime,
      overrideReason: o.reason?.trim() || null,
      overrideAuthorName: o.authorName?.trim() || null,
      // A ghost is a marker, not the game: no score, crew or hall coverage on it.
      homeScore: null,
      guestScore: null,
      anschreiber: null,
      zeitnehmer: null,
      shotclock: null,
      hallCoverage: null,
    };
  });
}

/**
 * The admin game plan: the match list plus ghost entries. `total` and
 * `hasMore` describe the real games only; ghosts are merged in by official
 * kickoff and sort after a real game at the identical kickoff, in either
 * direction.
 */
export async function getGamePlan(params: MatchListParams) {
  const [list, ownTeamIds] = await Promise.all([getOwnClubMatches(params), loadOwnTeamIds()]);
  const ghosts = ownTeamIds.length > 0 ? await getGhostEntries(ownTeamIds, params) : [];

  const direction = params.sort === "desc" ? -1 : 1;
  const kindRank = (item: GamePlanItem) => (item.kind === "ghost" ? 1 : 0);
  const items: GamePlanItem[] = [
    ...list.items.map((item) => ({ ...item, kind: "match" as const })),
    ...ghosts,
  ].sort((a, b) => {
    const byKickoff =
      a.kickoffDate.localeCompare(b.kickoffDate) || a.kickoffTime.localeCompare(b.kickoffTime);
    return byKickoff * direction || kindRank(a) - kindRank(b);
  });

  return { ...list, items };
}

/** Fill in the detail's hall coverage; call it once no transaction is open. */
export async function withHallCoverage(
  detail: MatchDetailResponse | null,
): Promise<MatchDetailResponse | null> {
  if (!detail) return null;
  const { id } = detail.match;
  const hallCoverage = (await hallCoverageByMatch([id])).get(id) ?? null;
  return { ...detail, match: { ...detail.match, hallCoverage } };
}

export async function getMatchDetail(id: number): Promise<MatchDetailResponse | null> {
  return withHallCoverage(await buildDetailResponse(getDb(), id));
}

// ── Match change history ───────────────────────────────────────────────────

export async function getMatchChangeHistory(
  matchId: number,
  params: { limit: number; offset: number },
): Promise<{ changes: MatchChangeHistoryItem[]; total: number }> {
  const { limit, offset } = params;

  const [totalRow] = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(matchChanges)
    .where(eq(matchChanges.matchId, matchId));

  const rows = await getDb()
    .select()
    .from(matchChanges)
    .where(eq(matchChanges.matchId, matchId))
    .orderBy(desc(matchChanges.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    changes: rows.map((r) => ({
      id: r.id,
      track: r.track,
      versionNumber: r.versionNumber,
      fieldName: r.fieldName,
      oldValue: r.oldValue,
      newValue: r.newValue,
      changedBy: r.changedBy,
      createdAt: r.createdAt.toISOString(),
    })),
    total: totalRow!.count,
  };
}

/**
 * Hall coverage per match: the hall time of the day a live home game at one of
 * our halls sits on, against the window all that day's games need. One
 * occupancy query for the whole batch; away games, cancelled games and games
 * elsewhere have no entry.
 */
async function hallCoverageByMatch(matchIds: number[]): Promise<Map<number, MatchHallCoverage>> {
  const asked = new Set(matchIds);
  const byMatch = new Map<number, MatchHallCoverage>();
  for (const day of await loadHomeGameDays({ matchIds })) {
    for (const game of day.games) {
      if (!asked.has(game.matchId)) continue;
      byMatch.set(game.matchId, {
        hallTime: day.hallTime,
        coverage: day.coverage,
        gapBeforeMinutes: day.gapBeforeMinutes,
        gapAfterMinutes: day.gapAfterMinutes,
        windowStart: day.windowStart,
        windowEnd: day.windowEnd,
        gameCount: day.games.length,
      });
    }
  }
  return byMatch;
}
