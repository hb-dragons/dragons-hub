import { getDb } from "../../config/database";
import {
  matches,
  matchOverrides,
  matchRemoteVersions,
  matchChanges,
  teams,
} from "@dragons/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { parseResult } from "@dragons/sdk";
import type { SdkSpielplanMatch, SdkGetGameResponse } from "@dragons/sdk";
import type { LeagueFetchedData } from "./data-fetcher";
import { computeEntityHash } from "./hash";
import type { SyncLogger } from "./sync-logger";
import type { CurrentRemoteSnapshot } from "@dragons/db/schema";
import { logger } from "../../config/logger";
import { publishDomainEvent, type TransactionClient } from "../events/event-publisher";
import { EVENT_TYPES } from "@dragons/shared";
import {
  extractPeriodScores,
  extractOvertimeDeltas,
  validScoreOrNull,
} from "./period-scores";
import {
  computeEffectiveChanges as computeEffectiveChangesFn,
  classifyMatchChanges,
  type FieldChange,
} from "./match-change-classifier";
import { officialVenueFromSnapshot } from "./official-venue";

const log = logger.child({ service: "matches-sync" });

export interface MatchesSyncResult {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: string[];
  durationMs: number;
}

interface RemoteSnapshot {
  matchNo: number;
  matchDay: number;
  kickoffDate: string;
  kickoffTime: string;
  leagueId: number | null;
  homeTeamApiId: number;
  guestTeamApiId: number;
  venueApiId: number | null;
  isConfirmed: boolean;
  isForfeited: boolean;
  isCancelled: boolean;
  homeScore: number | null;
  guestScore: number | null;
  homeHalftimeScore: number | null;
  guestHalftimeScore: number | null;
  periodFormat: "quarters" | null;
  homeQ1: number | null;
  guestQ1: number | null;
  homeQ2: number | null;
  guestQ2: number | null;
  homeQ3: number | null;
  guestQ3: number | null;
  homeQ4: number | null;
  guestQ4: number | null;
  homeOt1: number | null;
  guestOt1: number | null;
  homeOt2: number | null;
  guestOt2: number | null;
  sr1Open: boolean;
  sr2Open: boolean;
  sr3Open: boolean;
}

function buildMatchEntityName(
  basicMatch: SdkSpielplanMatch,
  leagueName?: string | null,
): string {
  const home = basicMatch.homeTeam?.teamname;
  const guest = basicMatch.guestTeam?.teamname;
  const teams = home && guest ? `${home} vs ${guest}` : null;
  const league = leagueName || basicMatch.ligaData?.liganame;
  const parts = [`#${basicMatch.matchNo}`];
  if (teams) parts.push(teams);
  if (league) parts.push(`(${league})`);
  return parts.join(" ");
}

function toRemoteSnapshot(
  basicMatch: SdkSpielplanMatch,
  details: SdkGetGameResponse | null,
  leagueId: number | null,
): RemoteSnapshot {
  const game = details?.game1;
  const parsedResult = parseResult(basicMatch.result);

  const homeScore = validScoreOrNull(game?.heimEndstand) ?? parsedResult.home;
  const guestScore = validScoreOrNull(game?.gastEndstand) ?? parsedResult.guest;

  const periodScores = extractPeriodScores(game);
  const overtimeDeltas = extractOvertimeDeltas(game, periodScores);

  return {
    matchNo: basicMatch.matchNo,
    matchDay: basicMatch.matchDay || 0,
    kickoffDate: basicMatch.kickoffDate,
    kickoffTime: basicMatch.kickoffTime,
    leagueId,
    homeTeamApiId: basicMatch.homeTeam!.teamPermanentId,
    guestTeamApiId: basicMatch.guestTeam!.teamPermanentId,
    venueApiId: game?.spielfeldId ?? null,
    isConfirmed: basicMatch.ergebnisbestaetigt,
    isForfeited: basicMatch.verzicht,
    isCancelled: basicMatch.abgesagt,
    homeScore,
    guestScore,
    homeHalftimeScore: validScoreOrNull(game?.heimHalbzeitstand),
    guestHalftimeScore: validScoreOrNull(game?.gastHalbzeitstand),
    ...periodScores,
    ...overtimeDeltas,
    sr1Open: details?.sr1?.offenAngeboten ?? false,
    sr2Open: details?.sr2?.offenAngeboten ?? false,
    sr3Open: details?.sr3?.offenAngeboten ?? false,
  };
}

/**
 * The hash payload behind the O(1) sync skip. It must cover every column the
 * sync writes from remote data, or a change confined to a missing column is
 * silently swallowed: the hash matches, the row is skipped, nothing is
 * persisted and no domain event fires. (issue #127)
 *
 * Covered: the whole `SNAPSHOT_DB_FIELDS` set, plus `homeTeamApiId` /
 * `guestTeamApiId` (see `TEAM_ID_FIELDS`), `leagueId`, and the resolved `venueId`.
 *
 * Deliberately outside the payload:
 * - `apiMatchId` — the identity the row is looked up by, constant by construction.
 * - `venueApiId` — superseded by `venueId`, see below.
 * - `homeQ5`–`guestQ8` — only an "achtel" match would fill them and
 *   `extractPeriodScores` returns all-null for that format, so sync never writes them.
 * - `currentRemoteVersion`, `currentLocalVersion`, `remoteDataHash`,
 *   `lastRemoteSync`, `createdAt`, `updatedAt` — sync bookkeeping, not remote data
 *   (hashing `remoteDataHash` would be self-referential).
 * - `venueNameOverride`, `anschreiber`, `zeitnehmer`, `shotclock`,
 *   `internalNotes`, `publicComment` — local-only columns with no remote
 *   counterpart. The sync leaves them alone, with one exception:
 *   `venueNameOverride` is cleared whenever the venue it describes stops being
 *   the displayed one (see `clearsVenueName` in the update path).
 *
 * `venueId` is the *resolved internal* id (what actually lands in the column),
 * not the raw `venueApiId`. Two reasons: the raw id is unrecoverable from the
 * stored row, so it could not be preserved across a detail-fetch failure the way
 * `PRESERVED_DETAIL_FIELDS` are and would flip the hash on every failed fetch
 * (issue #49); and hashing the resolved id also catches the case where the venue
 * only becomes mappable on a later run, which a remote-id hash would skip forever.
 */
function snapshotToHashData(
  snapshot: RemoteSnapshot,
  venueId: number | null,
): Record<string, unknown> {
  return {
    matchNo: snapshot.matchNo,
    matchDay: snapshot.matchDay,
    kickoffDate: snapshot.kickoffDate,
    kickoffTime: snapshot.kickoffTime,
    leagueId: snapshot.leagueId,
    venueId,
    homeTeamApiId: snapshot.homeTeamApiId,
    guestTeamApiId: snapshot.guestTeamApiId,
    isConfirmed: snapshot.isConfirmed,
    isForfeited: snapshot.isForfeited,
    isCancelled: snapshot.isCancelled,
    homeScore: snapshot.homeScore,
    guestScore: snapshot.guestScore,
    homeHalftimeScore: snapshot.homeHalftimeScore,
    guestHalftimeScore: snapshot.guestHalftimeScore,
    periodFormat: snapshot.periodFormat,
    homeQ1: snapshot.homeQ1,
    guestQ1: snapshot.guestQ1,
    homeQ2: snapshot.homeQ2,
    guestQ2: snapshot.guestQ2,
    homeQ3: snapshot.homeQ3,
    guestQ3: snapshot.guestQ3,
    homeQ4: snapshot.homeQ4,
    guestQ4: snapshot.guestQ4,
    homeOt1: snapshot.homeOt1,
    guestOt1: snapshot.guestOt1,
    homeOt2: snapshot.homeOt2,
    guestOt2: snapshot.guestOt2,
    sr1Open: snapshot.sr1Open,
    sr2Open: snapshot.sr2Open,
    sr3Open: snapshot.sr3Open,
  };
}

/**
 * Detail-sourced fields that `toRemoteSnapshot` can only populate from game
 * details. When the detail fetch fails they arrive at their "missing" default
 * (null for the scores, `false` for the sr*Open flags) even though the real
 * values are still persisted, so both the hash and the persisted row must fall
 * back to the existing values. Single source of truth for `resolveSnapshotForHash`
 * and the preservation block in the update path. (issue #49)
 */
const PRESERVED_DETAIL_FIELDS = [
  "homeHalftimeScore",
  "guestHalftimeScore",
  "periodFormat",
  "homeQ1",
  "guestQ1",
  "homeQ2",
  "guestQ2",
  "homeQ3",
  "guestQ3",
  "homeQ4",
  "guestQ4",
  "homeOt1",
  "guestOt1",
  "homeOt2",
  "guestOt2",
  "sr1Open",
  "sr2Open",
  "sr3Open",
] as const;

/**
 * Build the snapshot used for hashing and version snapshots. When game details
 * are unavailable, refill the detail-sourced fields from the already-persisted
 * row so the hash reflects what is actually stored. Without this the hash flips
 * on every detail-fetch failure, defeating the O(1) skip and churning the
 * version history with all-null snapshots. (issue #49)
 */
function resolveSnapshotForHash(
  snapshot: RemoteSnapshot,
  details: SdkGetGameResponse | null,
  existing: typeof matches.$inferSelect | null,
): RemoteSnapshot {
  // With details the snapshot is authoritative. Without them every detail field
  // is a "missing" default, so fall back to the persisted row for all of them.
  if (details || !existing) return snapshot;
  const resolved: RemoteSnapshot = { ...snapshot };
  for (const field of PRESERVED_DETAIL_FIELDS) {
    resolved[field] = existing[field] as never;
  }
  return resolved;
}

function computeEffectiveChanges(
  locked: typeof matches.$inferSelect,
  updateSet: Record<string, unknown>,
) {
  return computeEffectiveChangesFn(
    locked as unknown as Record<string, FieldValueShape>,
    updateSet,
    SNAPSHOT_DB_FIELDS as unknown as readonly string[],
  );
}

type FieldValueShape = string | number | boolean | null | undefined;

/**
 * Remote changes to fields the club has overridden. The sync never writes an
 * overridden column, so these never appear in the persisted diff — yet they
 * are new official values. Compared against the official value on record (the
 * current remote snapshot), not against the override, so the snapshot and the
 * remote audit trail move on while the override keeps the displayed value.
 *
 * Before this, a federation change confined to an overridden field (the usual
 * case: an admin moved the kickoff, then the federation followed) wrote no
 * snapshot but still advanced the hash, so the official value stayed stale for
 * good — and clearing the override restored that stale value.
 */
async function officialChangesToOverriddenFields(
  tx: TransactionClient,
  locked: typeof matches.$inferSelect,
  overriddenSet: ReadonlySet<string>,
  remoteSnapshot: RemoteSnapshot,
  /** The venue this run fetched; `undefined` when it could not tell. */
  remoteVenueId: number | null | undefined,
  venueIdLookup: ReadonlyMap<number, number>,
): Promise<{ changes: FieldChange[]; officialVenueId: number | null | undefined }> {
  const none = { changes: [], officialVenueId: undefined };
  const fields = SNAPSHOT_DB_FIELDS.filter((f) => overriddenSet.has(f));
  const venueOverridden = overriddenSet.has("venueId");
  if ((fields.length === 0 && !venueOverridden) || locked.currentRemoteVersion === 0) return none;
  const [current] = await tx
    .select({ snapshot: matchRemoteVersions.snapshot })
    .from(matchRemoteVersions)
    .where(
      and(
        eq(matchRemoteVersions.matchId, locked.id),
        eq(matchRemoteVersions.versionNumber, locked.currentRemoteVersion),
      ),
    );
  if (!current) return none;
  const official = current.snapshot as unknown as Record<string, FieldValueShape>;
  // A field a legacy snapshot does not carry has no official value on record.
  const known = fields.filter((f) => f in official);
  const next = Object.fromEntries(known.map((f) => [f, remoteSnapshot[f]]));
  const changes = computeEffectiveChangesFn(official, next, known);

  // `venueId` is overridable but lives outside SNAPSHOT_DB_FIELDS (the snapshot
  // stores the resolved id, the remote payload the raw one), so it is compared
  // on its own, under the same "no value on record, no change" rule.
  const officialVenueId = venueOverridden
    ? officialVenueFromSnapshot(official, (apiId) => venueIdLookup.get(apiId))
    : undefined;
  if (
    venueOverridden &&
    remoteVenueId !== undefined &&
    officialVenueId !== undefined &&
    officialVenueId !== remoteVenueId
  ) {
    changes.push({
      fieldName: "venueId",
      oldValue: officialVenueId === null ? null : String(officialVenueId),
      newValue: remoteVenueId === null ? null : String(remoteVenueId),
    });
  }
  return { changes, officialVenueId };
}

/** Same value for the column, e.g. "19:30" from the federation vs "19:30:00" stored. */
function sameFieldValue(
  locked: typeof matches.$inferSelect,
  field: string,
  value: unknown,
): boolean {
  if (!(SNAPSHOT_DB_FIELDS as readonly string[]).includes(field)) {
    return String(locked[field as keyof typeof locked] ?? "") === String(value ?? "");
  }
  return computeEffectiveChanges(locked, { [field]: value }).length === 0;
}

const SNAPSHOT_DB_FIELDS = [
  "matchNo",
  "matchDay",
  "kickoffDate",
  "kickoffTime",
  "isConfirmed",
  "isForfeited",
  "isCancelled",
  "homeScore",
  "guestScore",
  "homeHalftimeScore",
  "guestHalftimeScore",
  "periodFormat",
  "homeQ1",
  "guestQ1",
  "homeQ2",
  "guestQ2",
  "homeQ3",
  "guestQ3",
  "homeQ4",
  "guestQ4",
  "homeOt1",
  "guestOt1",
  "homeOt2",
  "guestOt2",
  "sr1Open",
  "sr2Open",
  "sr3Open",
] as const;

/**
 * The two team ids, handled like `leagueId` / `venueId`: hashed, written on both
 * insert and update, but kept out of `SNAPSHOT_DB_FIELDS` so `matchOverrides`
 * cannot lock them — they are the match's identity, not user-editable data.
 *
 * Before issue #133 they were hashed and inserted but never updated, so a
 * federation team swap flipped the hash (bypassing the O(1) skip), wrote a
 * `matchRemoteVersions` snapshot carrying the new ids, and left the row on the
 * old ones forever — every later run hashed equal and skipped. The update path
 * now writes them and records a `matchChanges` audit row per changed id.
 * `classifyMatchChanges` has no event type for a swap, so a swap on its own is
 * audit-only and emits no `match.*` event.
 */
const TEAM_ID_FIELDS = ["homeTeamApiId", "guestTeamApiId"] as const;

export { buildMatchEntityName };

export async function syncMatchesFromData(
  leagueData: LeagueFetchedData[],
  venueIdLookup: Map<number, number>,
  syncRunId: number | null,
  logger?: SyncLogger,
): Promise<MatchesSyncResult> {
  const startedAt = Date.now();
  const result: MatchesSyncResult = {
    total: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    errors: [],
    durationMs: 0,
  };

  // Batch-load all existing matches to avoid N+1 SELECTs
  const allApiMatchIds = leagueData
    .flatMap((d) => d.spielplan.map((m) => m.matchId))
    .filter((id): id is number => typeof id === "number" && id > 0);

  const existingMatchesByApiId = new Map<number, typeof matches.$inferSelect>();
  if (allApiMatchIds.length > 0) {
    const existingMatches = await getDb()
      .select()
      .from(matches)
      .where(inArray(matches.apiMatchId, allApiMatchIds));
    for (const m of existingMatches) {
      existingMatchesByApiId.set(m.apiMatchId, m);
    }
  }

  // `matches.homeTeamApiId` / `guestTeamApiId` are non-deferrable FKs on
  // `teams.apiTeamPermanentId`. In `fullSync` the teams stage commits every team
  // in this payload before matches run, but a team swap can still name a team
  // that stage never saw, and writing it would abort the whole per-match
  // transaction on an FK violation — losing the version snapshot and audit rows
  // with it. One batch SELECT tells us which ids are safe; a match naming an
  // unknown one is skipped whole, so neither the row nor its hash advances and
  // the next run (after the team lands) applies it. (issue #133)
  const allTeamApiIds = [
    ...new Set(
      leagueData.flatMap((d) =>
        d.spielplan.flatMap((m) => [
          m.homeTeam?.teamPermanentId,
          m.guestTeam?.teamPermanentId,
        ]),
      ).filter((id): id is number => typeof id === "number"),
    ),
  ];

  const knownTeamApiIds = new Set<number>();
  if (allTeamApiIds.length > 0) {
    const knownTeams = await getDb()
      .select({ apiTeamPermanentId: teams.apiTeamPermanentId })
      .from(teams)
      .where(inArray(teams.apiTeamPermanentId, allTeamApiIds));
    for (const t of knownTeams) {
      knownTeamApiIds.add(t.apiTeamPermanentId);
    }
  }

  for (const data of leagueData) {
    if (!data.leagueDbId) {
      result.errors.push(`No DB ID for league API ID ${data.leagueApiId}`);
      continue;
    }

    log.info(
      { leagueApiId: data.leagueApiId, count: data.spielplan.length },
      "Processing matches for league",
    );

    for (const basicMatch of data.spielplan) {
      const apiMatchId = basicMatch.matchId;
      if (!apiMatchId) {
        result.errors.push(
          `Match without matchId in league ${data.leagueApiId}`,
        );
        continue;
      }

      result.total++;
      const entityName = buildMatchEntityName(basicMatch, data.leagueName);

      try {

        if (!basicMatch.homeTeam || !basicMatch.guestTeam) {
          result.skipped++;
          await logger?.log({
            entityType: "match",
            entityId: String(apiMatchId),
            entityName,
            action: "skipped",
            message: "Missing home or guest team",
          });
          continue;
        }

        // FK guard, see `knownTeamApiIds` above. Skipping leaves the row and its
        // hash untouched, so this run persists nothing rather than half of a
        // swap, and the change is picked up once the team exists. (issue #133)
        const unknownTeamApiId = [
          basicMatch.homeTeam.teamPermanentId,
          basicMatch.guestTeam.teamPermanentId,
        ].find((id) => !knownTeamApiIds.has(id));

        if (unknownTeamApiId !== undefined) {
          result.skipped++;
          log.warn(
            { apiMatchId, teamApiId: unknownTeamApiId },
            "Match references a team that has not been synced yet — deferring",
          );
          await logger?.log({
            entityType: "match",
            entityId: String(apiMatchId),
            entityName,
            action: "skipped",
            message: `Team ${unknownTeamApiId} not synced yet`,
          });
          continue;
        }

        const details = data.gameDetails.get(apiMatchId) ?? null;
        const remoteSnapshot = toRemoteSnapshot(
          basicMatch,
          details,
          data.leagueDbId,
        );
        const existing = existingMatchesByApiId.get(apiMatchId) ?? null;

        // Hash (and snapshot) the values we will actually persist: when details
        // are unavailable the detail fields are refilled from the existing row so
        // an availability flip doesn't thrash the hash. (issue #49)
        const hashSnapshot = resolveSnapshotForHash(
          remoteSnapshot,
          details,
          existing,
        );
        const apiVenueId = remoteSnapshot.venueApiId;
        const internalVenueId = apiVenueId
          ? (venueIdLookup.get(apiVenueId) ?? null)
          : null;

        // The venue this run will actually persist: with details the remote value
        // wins (an unmapped or cleared venue clears the column); without them the
        // stored venue survives, exactly like PRESERVED_DETAIL_FIELDS. Hashing the
        // resolved value keeps the hash equal to what is stored. (issues #49, #127)
        const resolvedVenueId = details
          ? internalVenueId
          : (internalVenueId ?? existing?.venueId ?? null);

        const newHash = computeEntityHash(
          snapshotToHashData(hashSnapshot, resolvedVenueId),
        );

        if (existing) {
          // Hash-based skip: O(1) comparison
          if (existing.remoteDataHash === newHash) {
            result.skipped++;
            await logger?.log({
              entityType: "match",
              entityId: String(apiMatchId),
              entityName,
              action: "skipped",
              message: "No changes detected",
            });
            continue;
          }

          // Data changed — lock row and create version snapshot + field changes in transaction
          const effectiveChanges = await getDb().transaction(async (tx) => {
            // Re-read with FOR UPDATE to prevent concurrent version increments
            const [locked] = await tx
              .select()
              .from(matches)
              .where(eq(matches.id, existing.id))
              .for("update");

            if (!locked) return [];

            // Load active overrides for this match
            const overrides = await tx
              .select({ fieldName: matchOverrides.fieldName })
              .from(matchOverrides)
              .where(eq(matchOverrides.matchId, locked.id));
            const overriddenSet = new Set(overrides.map((o) => o.fieldName));

            // Build update set, skipping overridden fields
            const updateSet: Record<string, unknown> = {};
            for (const field of SNAPSHOT_DB_FIELDS) {
              if (!overriddenSet.has(field)) {
                updateSet[field] = remoteSnapshot[field];
              }
            }

            // Handle special fields not in SNAPSHOT_DB_FIELDS. Both are hashed
            // (issue #127), so a change confined to either still reaches here.
            // `venueId` repeats the `resolvedVenueId` rule against the locked
            // re-read, the same way PRESERVED_DETAIL_FIELDS below prefer `locked`.
            updateSet.leagueId = remoteSnapshot.leagueId;

            // `venueId` is overridable: a venue picked in the admin editor is
            // not overwritten. `remoteVenueId` is what the federation names on
            // this run, `undefined` when an overridden venue meets a failed
            // detail fetch — the stored value is then the override, not the
            // official venue, so there is nothing to fall back to.
            const venueOverridden = overriddenSet.has("venueId");
            const remoteVenueId: number | null | undefined = details
              ? internalVenueId
              : (internalVenueId ?? (venueOverridden ? undefined : locked.venueId));
            if (!venueOverridden) {
              updateSet.venueId = remoteVenueId;
            }

            // The team ids are unconditional: they sit outside the override
            // machinery on purpose (see TEAM_ID_FIELDS), and the FK guard above
            // has already established both are in `teams`. (issue #133)
            for (const field of TEAM_ID_FIELDS) {
              updateSet[field] = remoteSnapshot[field];
            }

            // When game details are unavailable, preserve every detail-sourced
            // field (scores arrive null, sr*Open flags arrive false) from the
            // persisted row so a detail-fetch failure neither regresses data nor
            // churns the version/audit history. Overridden fields keep their local
            // value and were already left out of the update set above. (issue #49)
            if (!details) {
              for (const field of PRESERVED_DETAIL_FIELDS) {
                if (!overriddenSet.has(field)) {
                  updateSet[field] = locked[field];
                }
              }
            }

            // Compute effective changes (what actually changes in DB)
            const effective = computeEffectiveChanges(locked, updateSet);

            // Team swap (team ids not in SNAPSHOT_DB_FIELDS, checked separately).
            // Audit-only: `classifyMatchChanges` maps no event onto these field
            // names, so a swap alone bumps the version and writes `matchChanges`
            // rows without emitting a `match.*` event. (issue #133)
            for (const field of TEAM_ID_FIELDS) {
              if (locked[field] !== remoteSnapshot[field]) {
                effective.push({
                  fieldName: field,
                  oldValue: String(locked[field]),
                  newValue: String(remoteSnapshot[field]),
                });
              }
            }

            // Venue change (venueId not in SNAPSHOT_DB_FIELDS, checked separately)
            const venueMoved =
              !venueOverridden &&
              String(locked.venueId ?? "") !== String(updateSet.venueId ?? "");
            if (venueMoved) {
              effective.push({
                fieldName: "venueId",
                oldValue: locked.venueId != null ? String(locked.venueId) : null,
                newValue: updateSet.venueId != null ? String(updateSet.venueId as number) : null,
              });
            }

            const { changes: officialChanges, officialVenueId } =
              await officialChangesToOverriddenFields(
                tx,
                locked,
                overriddenSet,
                remoteSnapshot,
                remoteVenueId,
                venueIdLookup,
              );

            // The federation adopted the venue the club had picked: the override
            // has done its job and is released in the loop below.
            const venueAdopted =
              venueOverridden &&
              remoteVenueId !== undefined &&
              remoteVenueId === locked.venueId;

            // `venueNameOverride` is free text describing the displayed venue.
            // Once the federation moves the match, or adopts the picked venue,
            // it describes a venue that is no longer (or no longer only) a local
            // choice, and keeping it would show a stale name over the right id.
            const clearsVenueName =
              (venueMoved || venueAdopted) && locked.venueNameOverride != null;
            if (clearsVenueName) {
              updateSet.venueNameOverride = null;
            }

            // What the federation changed: the persisted diff plus the official
            // values behind overrides. Events stay on `effective` alone — an
            // overridden field's displayed value did not move, and the conflict
            // is reported as override.conflict below.
            const remoteChanges = [...effective, ...officialChanges];

            // The venue the new snapshot puts on record. For an overridden
            // venue that is the fetched one, else the one already on record;
            // when neither is known the key is left out, which
            // `officialVenueFromSnapshot` reads as "cannot say".
            const snapshotVenueId = venueOverridden
              ? (remoteVenueId !== undefined ? remoteVenueId : officialVenueId)
              : remoteVenueId;
            const versionSnapshot = {
              ...hashSnapshot,
              ...(snapshotVenueId !== undefined ? { venueId: snapshotVenueId } : {}),
            };

            // Only snapshot a new remote version, bump currentRemoteVersion, and
            // write audit rows when the federation actually changed something. A detail-fetch
            // failure leaves the snapshot's detail fields null, but the preservation
            // block above keeps the stored values, so `effective` is empty — we must
            // not churn the version history or write "X -> null" audit rows. Audit
            // rows derive from `effective` (the real persisted diff), never the raw
            // snapshot. (issue #49)
            const newVersionNumber =
              remoteChanges.length > 0
                ? locked.currentRemoteVersion + 1
                : locked.currentRemoteVersion;

            if (remoteChanges.length > 0) {
              await tx.insert(matchRemoteVersions).values({
                matchId: locked.id,
                versionNumber: newVersionNumber,
                syncRunId,
                snapshot: versionSnapshot as unknown as CurrentRemoteSnapshot,
                dataHash: newHash,
              });

              const auditChanges = clearsVenueName
                ? [
                    ...remoteChanges,
                    {
                      fieldName: "venueNameOverride",
                      oldValue: locked.venueNameOverride,
                      newValue: null,
                    },
                  ]
                : remoteChanges;
              await tx.insert(matchChanges).values(
                auditChanges.map((change) => ({
                  matchId: locked.id,
                  track: "remote" as const,
                  versionNumber: newVersionNumber,
                  fieldName: change.fieldName,
                  oldValue: change.oldValue,
                  newValue: change.newValue,
                })),
              );
            }

            // Auto-release or conflict: check each overridden field
            for (const fieldName of overriddenSet) {
              const isVenue = fieldName === "venueId";
              // Nothing to compare against: an overridden venue on a run whose
              // detail fetch failed, or a field the federation payload does not
              // carry at all (the "achtel" periods). Without this the latter
              // raised a conflict against an empty remote value on every change.
              if (isVenue ? remoteVenueId === undefined : !(fieldName in remoteSnapshot)) {
                continue;
              }
              const remoteVal = String(
                (isVenue ? remoteVenueId : remoteSnapshot[fieldName as keyof RemoteSnapshot]) ?? "",
              );
              const lockedVal = String(
                locked[fieldName as keyof typeof locked] ?? "",
              );
              const adopted = isVenue
                ? venueAdopted
                : sameFieldValue(locked, fieldName, remoteSnapshot[fieldName as keyof RemoteSnapshot]);
              if (adopted) {
                // Remote now matches local override — auto-release
                await tx
                  .delete(matchOverrides)
                  .where(
                    and(
                      eq(matchOverrides.matchId, locked.id),
                      eq(matchOverrides.fieldName, fieldName),
                    ),
                  );
              } else {
                try {
                  await publishDomainEvent(
                    {
                      type: EVENT_TYPES.OVERRIDE_CONFLICT,
                      source: "sync",
                      entityType: "match",
                      entityId: existing.id,
                      entityName,
                      deepLinkPath: `/admin/matches/${existing.id}`,
                      payload: {
                        matchNo: basicMatch.matchNo,
                        homeTeam: basicMatch.homeTeam?.teamname ?? "Unknown",
                        guestTeam: basicMatch.guestTeam?.teamname ?? "Unknown",
                        fieldName,
                        localValue: lockedVal,
                        newRemoteValue: remoteVal,
                      },
                      syncRunId,
                    },
                    tx,
                  );
                } catch (error) {
                  log.warn({ err: error, matchId: existing.id, fieldName }, "Failed to emit override.conflict event");
                }
              }
            }

            // Update match record
            await tx
              .update(matches)
              .set({
                ...updateSet,
                currentRemoteVersion: newVersionNumber,
                remoteDataHash: newHash,
                lastRemoteSync: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(matches.id, locked.id));

            // Publish match.* events INSIDE the transaction. The old order
            // published after the tx committed, so a crash between commit and the
            // event insert permanently lost these high-urgency events (there was
            // no outbox row to recover). Passing tx inserts them atomically with
            // the match write; the 30s outbox poller enqueues them after commit.
            if (effective.length > 0) {
              const homeTeamName = basicMatch.homeTeam?.teamname ?? "Unknown";
              const guestTeamName = basicMatch.guestTeam?.teamname ?? "Unknown";
              const leagueName = data.leagueName ?? "";
              const teamIds = [remoteSnapshot.homeTeamApiId, remoteSnapshot.guestTeamApiId];
              const matchEventTypes = classifyMatchChanges(effective);

              for (const eventType of matchEventTypes) {
                try {
                  const eventPayload: Record<string, unknown> = {
                    matchNo: basicMatch.matchNo,
                    homeTeam: homeTeamName,
                    guestTeam: guestTeamName,
                    leagueName,
                    leagueId: data.leagueDbId,
                    teamIds,
                    // The local matches row id, so push templates can deep-link
                    // to /game/:id instead of emitting "/game/undefined".
                    matchId: existing.id,
                  };

                  if (
                    eventType === EVENT_TYPES.MATCH_CANCELLED ||
                    eventType === EVENT_TYPES.MATCH_FORFEITED
                  ) {
                    // The outcome templates name the kickoff the outcome applies
                    // to; the post-update remote values are that kickoff.
                    eventPayload.kickoffDate = updateSet.kickoffDate ?? locked.kickoffDate;
                    eventPayload.kickoffTime = updateSet.kickoffTime ?? locked.kickoffTime;
                  }

                  if (eventType === EVENT_TYPES.MATCH_SCHEDULE_CHANGED) {
                    eventPayload.changes = effective
                      .filter((c) => c.fieldName === "kickoffDate" || c.fieldName === "kickoffTime")
                      .map((c) => ({ field: c.fieldName, oldValue: c.oldValue, newValue: c.newValue }));
                  } else if (eventType === EVENT_TYPES.MATCH_VENUE_CHANGED) {
                    const venueChange = effective.find((c) => c.fieldName === "venueId");
                    eventPayload.oldVenueId = venueChange?.oldValue ? Number(venueChange.oldValue) : null;
                    eventPayload.oldVenueName = null;
                    eventPayload.newVenueId = venueChange?.newValue ? Number(venueChange.newValue) : null;
                    eventPayload.newVenueName = null;
                  } else if (eventType === EVENT_TYPES.MATCH_RESULT_ENTERED) {
                    const homeScoreChange = effective.find((c) => c.fieldName === "homeScore");
                    const guestScoreChange = effective.find((c) => c.fieldName === "guestScore");
                    eventPayload.homeScore = homeScoreChange?.newValue ? Number(homeScoreChange.newValue) : 0;
                    eventPayload.guestScore = guestScoreChange?.newValue ? Number(guestScoreChange.newValue) : 0;
                  } else if (eventType === EVENT_TYPES.MATCH_RESULT_CHANGED) {
                    const homeScoreChange = effective.find((c) => c.fieldName === "homeScore");
                    const guestScoreChange = effective.find((c) => c.fieldName === "guestScore");
                    eventPayload.oldHomeScore = homeScoreChange?.oldValue ? Number(homeScoreChange.oldValue) : 0;
                    eventPayload.oldGuestScore = guestScoreChange?.oldValue ? Number(guestScoreChange.oldValue) : 0;
                    eventPayload.newHomeScore = homeScoreChange?.newValue ? Number(homeScoreChange.newValue) : 0;
                    eventPayload.newGuestScore = guestScoreChange?.newValue ? Number(guestScoreChange.newValue) : 0;
                  } else if (eventType === EVENT_TYPES.MATCH_CONFIRMED) {
                    const homeScoreChange = effective.find((c) => c.fieldName === "homeScore");
                    const guestScoreChange = effective.find((c) => c.fieldName === "guestScore");
                    eventPayload.homeScore = homeScoreChange?.newValue ? Number(homeScoreChange.newValue) : (remoteSnapshot.homeScore ?? null);
                    eventPayload.guestScore = guestScoreChange?.newValue ? Number(guestScoreChange.newValue) : (remoteSnapshot.guestScore ?? null);
                  }

                  await publishDomainEvent(
                    {
                      type: eventType,
                      source: "sync",
                      entityType: "match",
                      entityId: existing.id,
                      entityName,
                      deepLinkPath: `/admin/matches/${existing.id}`,
                      payload: eventPayload,
                      syncRunId,
                    },
                    tx,
                  );
                } catch (error) {
                  log.warn({ err: error, eventType, matchId: existing.id }, "Failed to emit match event");
                }
              }
            }

            return effective;
          });

          if (effectiveChanges.length > 0) {
            result.updated++;
            await logger?.log({
              entityType: "match",
              entityId: String(apiMatchId),
              entityName,
              action: "updated",
              message: `Updated match ${apiMatchId}`,
            });
          } else {
            result.skipped++;
            await logger?.log({
              entityType: "match",
              entityId: String(apiMatchId),
              entityName,
              action: "skipped",
              message: "Hash updated, no effective data changes",
            });
          }
        } else {
          // Create new match — insert, version snapshot, and the match.created
          // event in ONE transaction so a crash between the row write and the
          // event insert can't lose the event (the old order ran all three
          // outside any transaction). Passing tx inserts the event atomically
          // with the match; the 30s outbox poller enqueues it after commit.
          await getDb().transaction(async (tx) => {
            const [newMatch] = await tx
              .insert(matches)
              .values({
                apiMatchId,
                matchNo: remoteSnapshot.matchNo,
                matchDay: remoteSnapshot.matchDay,
                kickoffDate: remoteSnapshot.kickoffDate,
                kickoffTime: remoteSnapshot.kickoffTime,
                leagueId: remoteSnapshot.leagueId,
                homeTeamApiId: remoteSnapshot.homeTeamApiId,
                guestTeamApiId: remoteSnapshot.guestTeamApiId,
                venueId: internalVenueId,
                isConfirmed: remoteSnapshot.isConfirmed,
                isForfeited: remoteSnapshot.isForfeited,
                isCancelled: remoteSnapshot.isCancelled,
                homeScore: remoteSnapshot.homeScore,
                guestScore: remoteSnapshot.guestScore,
                homeHalftimeScore: remoteSnapshot.homeHalftimeScore,
                guestHalftimeScore: remoteSnapshot.guestHalftimeScore,
                periodFormat: remoteSnapshot.periodFormat,
                homeQ1: remoteSnapshot.homeQ1,
                guestQ1: remoteSnapshot.guestQ1,
                homeQ2: remoteSnapshot.homeQ2,
                guestQ2: remoteSnapshot.guestQ2,
                homeQ3: remoteSnapshot.homeQ3,
                guestQ3: remoteSnapshot.guestQ3,
                homeQ4: remoteSnapshot.homeQ4,
                guestQ4: remoteSnapshot.guestQ4,
                homeOt1: remoteSnapshot.homeOt1,
                guestOt1: remoteSnapshot.guestOt1,
                homeOt2: remoteSnapshot.homeOt2,
                guestOt2: remoteSnapshot.guestOt2,
                sr1Open: remoteSnapshot.sr1Open,
                sr2Open: remoteSnapshot.sr2Open,
                sr3Open: remoteSnapshot.sr3Open,
                currentRemoteVersion: 1,
                currentLocalVersion: 0,
                remoteDataHash: newHash,
                lastRemoteSync: new Date(),
              })
              .returning();

            if (newMatch) {
              await tx.insert(matchRemoteVersions).values({
                matchId: newMatch.id,
                versionNumber: 1,
                syncRunId,
                snapshot: { ...remoteSnapshot, venueId: internalVenueId } as unknown as CurrentRemoteSnapshot,
                dataHash: newHash,
              });

              // Emit match.created event for new match
              try {
                await publishDomainEvent(
                  {
                    type: EVENT_TYPES.MATCH_CREATED,
                    source: "sync",
                    entityType: "match",
                    entityId: newMatch.id,
                    entityName,
                    deepLinkPath: `/admin/matches/${newMatch.id}`,
                    payload: {
                      matchNo: basicMatch.matchNo,
                      homeTeam: basicMatch.homeTeam?.teamname ?? "Unknown",
                      guestTeam: basicMatch.guestTeam?.teamname ?? "Unknown",
                      leagueId: data.leagueDbId,
                      leagueName: data.leagueName ?? "",
                      kickoffDate: remoteSnapshot.kickoffDate,
                      kickoffTime: remoteSnapshot.kickoffTime,
                      venueId: internalVenueId,
                      venueName: null,
                      teamIds: [remoteSnapshot.homeTeamApiId, remoteSnapshot.guestTeamApiId],
                    },
                    syncRunId,
                  },
                  tx,
                );
              } catch (error) {
                log.warn({ err: error, matchId: newMatch.id }, "Failed to emit match.created event");
              }
            }
          });

          result.created++;

          await logger?.log({
            entityType: "match",
            entityId: String(apiMatchId),
            entityName,
            action: "created",
            message: `Created match ${apiMatchId}`,
          });
        }
      } catch (error) {
        result.failed++;
        const message =
          error instanceof Error ? error.message : "Unknown error";
        result.errors.push(`Failed to sync match ${apiMatchId}: ${message}`);
        await logger?.log({
          entityType: "match",
          entityId: String(apiMatchId),
          entityName,
          action: "failed",
          message: `Failed to sync match: ${message}`,
        });
      }
    }
  }

  result.durationMs = Date.now() - startedAt;
  log.info(
    { durationMs: result.durationMs, created: result.created, updated: result.updated, skipped: result.skipped, errors: result.errors.length },
    "Matches sync completed",
  );

  return result;
}
