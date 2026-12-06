import { getDb } from "../../config/database";
import {
  matches,
  matchOverrides,
  matchRemoteVersions,
  matchLocalVersions,
  matchChanges,
  teams,
  teamEntries,
  leagues,
} from "@dragons/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { NO_SEASON } from "../season-scope";
import { OVERRIDABLE_FIELDS, LOCAL_ONLY_FIELDS } from "./match-diff.service";

/**
 * Overridable columns that are NOT NULL in `matches` (migration 0042). Clearing
 * an override on one of these restores `false` when there is nothing to restore
 * from remote — `null` would violate the constraint.
 */
const NOT_NULL_STATUS_FIELDS = new Set<string>(["isForfeited", "isCancelled"]);
import type { MatchDetailResponse, EventType } from "@dragons/shared";
import { EVENT_TYPES } from "@dragons/shared";
import type { MatchUpdateData, TransactionClient } from "./match-query.service";
import {
  buildDetailResponse,
  loadOfficialVenueId,
  loadRemoteSnapshot,
  withHallCoverage,
} from "./match-query.service";
import { normalizeTime } from "../sync/match-change-classifier";

/** Column value as the audit trail stores it; kickoff times compare as HH:MM. */
function fieldString(field: string, value: unknown): string | null {
  if (value == null) return null;
  return field === "kickoffTime" ? normalizeTime(String(value)) : String(value);
}
import { publishDomainEvent } from "../events/event-publisher";
import { logger } from "../../config/logger";

const log = logger.child({ service: "match-admin" });

async function loadTeamNames(
  tx: TransactionClient,
  leagueId: number | null,
  homeApiId: number,
  guestApiId: number,
): Promise<{ home: string; guest: string }> {
  // customName lives on team_entries now, scoped to the match's season
  // (leagueId -> leagues.seasonRefId). No league (or no matching league row)
  // means no season to scope to, so NO_SEASON — a value no leagues.id can ever
  // hold — makes the entry join match nothing rather than falling back to the
  // pre-entries teams.customName (that column no longer exists; this note is
  // historical context for why the join is scoped by season at all).
  let seasonId = NO_SEASON;
  if (leagueId !== null) {
    const [league] = await tx
      .select({ seasonRefId: leagues.seasonRefId })
      .from(leagues)
      .where(eq(leagues.id, leagueId))
      .limit(1);
    seasonId = league?.seasonRefId ?? NO_SEASON;
  }

  const rows = await tx
    .select({
      apiId: teams.apiTeamPermanentId,
      name: teams.name,
      customName: teamEntries.customName,
    })
    .from(teams)
    .leftJoin(
      teamEntries,
      and(eq(teamEntries.teamId, teams.id), eq(teamEntries.seasonId, seasonId)),
    )
    .where(inArray(teams.apiTeamPermanentId, [homeApiId, guestApiId]));
  const byId = new Map(rows.map((r) => [r.apiId, r.customName ?? r.name]));
  return {
    home: byId.get(homeApiId) ?? `Team ${homeApiId}`,
    guest: byId.get(guestApiId) ?? `Team ${guestApiId}`,
  };
}

// ── Re-exports ──────────────────────────────────────────────────────────────

export { computeDiffs } from "./match-diff.service";

export type { MatchDetailResponse } from "@dragons/shared";
export {
  getOwnClubMatches,
  getGamePlan,
  getMatchDetail,
  getMatchChangeHistory,
} from "./match-query.service";
export type { MatchUpdateData } from "./match-query.service";

// ── Write operations ────────────────────────────────────────────────────────

export async function updateMatchLocal(
  id: number,
  data: MatchUpdateData,
  changedBy: string,
): Promise<MatchDetailResponse | null> {
  const detail = await getDb().transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(matches)
      .where(eq(matches.id, id))
      .for("update");

    if (!locked) return null;

    const allFields = [...OVERRIDABLE_FIELDS, ...LOCAL_ONLY_FIELDS] as const;
    const fieldChanges: { field: string; oldValue: string | null; newValue: string | null }[] = [];
    const updateValues: Record<string, string | number | boolean | null> = {};
    // Fields whose override row goes away: cleared explicitly (null), or set to
    // the value the federation already has.
    const clearedOverrides = new Set<string>();
    const isOverridable = (field: string) =>
      (OVERRIDABLE_FIELDS as readonly string[]).includes(field);

    const input: Record<string, unknown> = { ...data };

    const existingOverrides = await tx
      .select({ fieldName: matchOverrides.fieldName })
      .from(matchOverrides)
      .where(eq(matchOverrides.matchId, id));
    const overridden = new Set(existingOverrides.map((o) => o.fieldName));

    // The editor has one venue control: the name, plus the id when the name
    // was picked from the list. Clearing the name therefore also gives up a
    // picked venue, or the match would keep a venue the form no longer shows.
    if (
      input.venueNameOverride === null &&
      input.venueId === undefined &&
      overridden.has("venueId")
    ) {
      input.venueId = null;
    }

    // Official values, for restoring on clear and for spotting an edit that
    // only repeats what the federation already says.
    let remoteSnapshot: Record<string, unknown> | null = null;
    const touchesOverridable = OVERRIDABLE_FIELDS.some((f) => input[f] !== undefined);
    if (touchesOverridable && locked.currentRemoteVersion > 0) {
      remoteSnapshot = await loadRemoteSnapshot(tx, id, locked.currentRemoteVersion);
    }
    const officialVenueId =
      input.venueId !== undefined
        ? await loadOfficialVenueId(tx, remoteSnapshot)
        : undefined;
    /** `undefined`: no official value on record for this field. */
    const officialOf = (field: string): unknown => {
      if (field === "venueId") return officialVenueId;
      return remoteSnapshot && field in remoteSnapshot
        ? (remoteSnapshot[field] ?? null)
        : undefined;
    };

    // Set when a venue override is given up but the snapshot cannot say what
    // the official venue is: the stored value stays and the hash is dropped so
    // the next sync writes the federation's venue instead of skipping the row.
    let forceResync = false;

    for (const field of allFields) {
      let rawVal = input[field] as string | number | boolean | null | undefined;
      // A venue pick that ends takes its display name with it.
      if (field === "venueNameOverride" && clearedOverrides.has("venueId")) {
        rawVal = null;
      }
      if (rawVal === undefined) continue;

      let newVal = rawVal;
      if (isOverridable(field)) {
        const official = officialOf(field);
        if (rawVal === null) {
          // Clearing an overridable field restores the remote value.
          clearedOverrides.add(field);
          if (field === "venueId" && official === undefined) {
            newVal = locked.venueId;
            forceResync = true;
          } else {
            // Status flags are NOT NULL in the schema, and there may be no remote
            // snapshot to restore from (never synced, or a purely local match).
            // Their cleared value is `false` — writing null violates the constraint.
            const cleared = NOT_NULL_STATUS_FIELDS.has(field) ? false : null;
            newVal = (official ?? cleared) as typeof rawVal;
          }
        } else if (
          official !== undefined &&
          fieldString(field, rawVal) === fieldString(field, official)
        ) {
          // Same as the official value: nothing to override. Without this an
          // edit back to the federation's value left an override row behind,
          // which the sync only releases on the next remote change.
          clearedOverrides.add(field);
        }
      }

      const oldStr = fieldString(field, locked[field as keyof typeof locked]);
      const newStr = fieldString(field, newVal);

      if (oldStr !== newStr) {
        fieldChanges.push({ field, oldValue: oldStr, newValue: newStr });
        updateValues[field] = newVal;
      }
    }

    // Delete override rows for cleared fields (even if value didn't change)
    for (const field of clearedOverrides) {
      await tx.delete(matchOverrides).where(
        and(
          eq(matchOverrides.matchId, id),
          eq(matchOverrides.fieldName, field),
        ),
      );
    }

    if (forceResync) {
      await tx.update(matches).set({ remoteDataHash: null }).where(eq(matches.id, id));
    }

    if (fieldChanges.length === 0) {
      // No actual value changes — return current state from within the transaction
      return buildDetailResponse(tx, id);
    }

    const newVersion = locked.currentLocalVersion + 1;

    // Build snapshot of all editable fields
    const snapshot: Record<string, string | number | boolean | null> = {};
    for (const field of allFields) {
      snapshot[field] = (field in updateValues
        ? updateValues[field]
        : locked[field as keyof typeof locked]) as string | number | boolean | null;
    }

    await tx.insert(matchLocalVersions).values({
      matchId: id,
      versionNumber: newVersion,
      changedBy,
      changeReason: data.changeReason ?? null,
      snapshot,
      dataHash: "",
      baseRemoteVersion: locked.currentRemoteVersion,
    });

    await tx.insert(matchChanges).values(
      fieldChanges.map((change) => ({
        matchId: id,
        track: "local" as const,
        versionNumber: newVersion,
        fieldName: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
        changedBy,
      })),
    );

    const overridableChanges = fieldChanges.filter(
      (c) =>
        (OVERRIDABLE_FIELDS as readonly string[]).includes(c.field) &&
        !clearedOverrides.has(c.field),
    );
    if (overridableChanges.length > 0) {
      await tx
        .insert(matchOverrides)
        .values(
          overridableChanges.map((change) => ({
            matchId: id,
            fieldName: change.field,
            reason: data.changeReason ?? null,
            changedBy,
          })),
        )
        .onConflictDoUpdate({
          target: [matchOverrides.matchId, matchOverrides.fieldName],
          set: {
            reason: data.changeReason ?? null,
            changedBy,
            updatedAt: new Date(),
          },
        });
    }

    await tx
      .update(matches)
      .set({
        ...updateValues,
        currentLocalVersion: newVersion,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, id));

    // Emit domain events based on what changed
    const changedFieldNames = new Set(fieldChanges.map((c) => c.field));
    const entityName = `Match #${locked.matchNo}`;

    const teamIds = [locked.homeTeamApiId, locked.guestTeamApiId];
    const teamNames = await loadTeamNames(tx, locked.leagueId, locked.homeTeamApiId, locked.guestTeamApiId);
    // Kickoff *after* this edit: `updateValues` holds what is being written,
    // `locked` the pre-edit row.
    const effectiveKickoff = (field: "kickoffDate" | "kickoffTime"): string | null => {
      const value = field in updateValues ? updateValues[field] : locked[field];
      return value == null ? null : String(value);
    };
    const emitEvent = async (eventType: EventType, extraPayload: Record<string, unknown>) => {
      try {
        await publishDomainEvent({
          type: eventType,
          source: "manual",
          actor: changedBy,
          entityType: "match",
          entityId: id,
          entityName,
          deepLinkPath: `/admin/matches/${id}`,
          payload: {
            matchNo: locked.matchNo,
            homeTeam: teamNames.home,
            guestTeam: teamNames.guest,
            leagueId: locked.leagueId,
            teamIds,
            // The local matches row id, so the push templates can deep-link to
            // /game/:id. Without it match.cancelled emitted "/game/undefined"
            // and its template threw out of dispatch on the missing kickoff.
            matchId: id,
            kickoffDate: effectiveKickoff("kickoffDate"),
            kickoffTime: effectiveKickoff("kickoffTime"),
            ...extraPayload,
          },
        }, tx);
      } catch (error) {
        log.warn({ err: error, eventType, matchId: id }, "Failed to emit match admin event");
      }
    };

    if (changedFieldNames.has("kickoffDate") || changedFieldNames.has("kickoffTime")) {
      // The base payload already carries the effective kickoffDate, so urgency
      // is classified on how soon the match is even for a time-only change.
      await emitEvent(EVENT_TYPES.MATCH_SCHEDULE_CHANGED, {
        leagueName: "",
        changes: fieldChanges
          .filter((c) => c.field === "kickoffDate" || c.field === "kickoffTime")
          .map((c) => ({ field: c.field, oldValue: c.oldValue, newValue: c.newValue })),
      });
    }

    if (changedFieldNames.has("venueId")) {
      const venueChange = fieldChanges.find((c) => c.field === "venueId");
      await emitEvent(EVENT_TYPES.MATCH_VENUE_CHANGED, {
        leagueName: "",
        oldVenueId: venueChange?.oldValue ? Number(venueChange.oldValue) : null,
        oldVenueName: null,
        newVenueId: venueChange?.newValue ? Number(venueChange.newValue) : null,
        newVenueName: null,
      });
    }

    if (changedFieldNames.has("isCancelled")) {
      const change = fieldChanges.find((c) => c.field === "isCancelled");
      if (change?.newValue === "true") {
        await emitEvent(EVENT_TYPES.MATCH_CANCELLED, {
          leagueName: "",
          reason: data.changeReason ?? null,
        });
      }
    }

    if (changedFieldNames.has("isForfeited")) {
      const change = fieldChanges.find((c) => c.field === "isForfeited");
      if (change?.newValue === "true") {
        await emitEvent(EVENT_TYPES.MATCH_FORFEITED, {
          leagueName: "",
        });
      }
    }

    // Re-query within transaction for full response
    return buildDetailResponse(tx, id);
  });
  return withHallCoverage(detail);
}

export async function releaseOverride(
  matchId: number,
  fieldName: string,
  changedBy: string,
): Promise<MatchDetailResponse | null> {
  const detail = await getDb().transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(matches)
      .where(eq(matches.id, matchId))
      .for("update");

    if (!locked) return null;

    // Check if override exists
    const [override] = await tx
      .select()
      .from(matchOverrides)
      .where(
        and(
          eq(matchOverrides.matchId, matchId),
          eq(matchOverrides.fieldName, fieldName),
        ),
      )
      .limit(1);

    if (!override) return null;

    // Load latest remote snapshot to get the remote value
    let remoteValue: unknown = null;
    let officialVenueId: number | null | undefined;
    if (locked.currentRemoteVersion > 0) {
      const [latestRemote] = await tx
        .select({ snapshot: matchRemoteVersions.snapshot })
        .from(matchRemoteVersions)
        .where(
          and(
            eq(matchRemoteVersions.matchId, matchId),
            eq(matchRemoteVersions.versionNumber, locked.currentRemoteVersion),
          ),
        )
        .limit(1);
      const snapshot = latestRemote?.snapshot as Record<string, unknown> | undefined;
      remoteValue = snapshot?.[fieldName] ?? null;
      if (fieldName === "venueId") {
        officialVenueId = await loadOfficialVenueId(tx, snapshot ?? null);
      }
    }

    // A venue the snapshot cannot vouch for: keep what is stored and drop the
    // hash, so the next sync writes the federation's venue instead of skipping.
    const venueUnknown = fieldName === "venueId" && officialVenueId === undefined;
    if (fieldName === "venueId") {
      remoteValue = venueUnknown ? locked.venueId : officialVenueId;
    }
    // The display name belongs to the pick and goes with it.
    const dropsVenueName = fieldName === "venueId" && locked.venueNameOverride != null;

    // Restore remote value to the matches column
    const newVersion = locked.currentLocalVersion + 1;
    const currentValue = locked[fieldName as keyof typeof locked];
    const currentStr = currentValue == null ? null : String(currentValue);
    const remoteStr = remoteValue == null ? null : String(remoteValue);

    // Record the change
    await tx.insert(matchChanges).values([
      {
        matchId,
        track: "local" as const,
        versionNumber: newVersion,
        fieldName,
        oldValue: currentStr,
        newValue: remoteStr,
        changedBy,
      },
      ...(dropsVenueName
        ? [
            {
              matchId,
              track: "local" as const,
              versionNumber: newVersion,
              fieldName: "venueNameOverride",
              oldValue: locked.venueNameOverride,
              newValue: null,
              changedBy,
            },
          ]
        : []),
    ]);

    // Build snapshot
    const allFields = [...OVERRIDABLE_FIELDS, ...LOCAL_ONLY_FIELDS] as const;
    const snapshot: Record<string, string | number | boolean | null> = {};
    for (const f of allFields) {
      snapshot[f] = (f === fieldName
        ? remoteValue
        : f === "venueNameOverride" && dropsVenueName
          ? null
          : locked[f as keyof typeof locked]) as string | number | boolean | null;
    }

    await tx.insert(matchLocalVersions).values({
      matchId,
      versionNumber: newVersion,
      changedBy,
      changeReason: `Released override for ${fieldName}`,
      snapshot,
      dataHash: "",
      baseRemoteVersion: locked.currentRemoteVersion,
    });

    // Restore value and delete override
    await tx
      .update(matches)
      .set({
        [fieldName]: remoteValue,
        ...(dropsVenueName ? { venueNameOverride: null } : {}),
        ...(venueUnknown ? { remoteDataHash: null } : {}),
        currentLocalVersion: newVersion,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, matchId));

    await tx.delete(matchOverrides).where(
      and(
        eq(matchOverrides.matchId, matchId),
        eq(matchOverrides.fieldName, fieldName),
      ),
    );

    const teamNames = await loadTeamNames(tx, locked.leagueId, locked.homeTeamApiId, locked.guestTeamApiId);
    const basePayload = {
      matchNo: locked.matchNo,
      homeTeam: teamNames.home,
      guestTeam: teamNames.guest,
      leagueId: locked.leagueId,
      teamIds: [locked.homeTeamApiId, locked.guestTeamApiId],
    };
    const entityName = `Match #${locked.matchNo}`;

    try {
      await publishDomainEvent({
        type: EVENT_TYPES.OVERRIDE_REVERTED,
        source: "manual",
        actor: changedBy,
        entityType: "match",
        entityId: matchId,
        entityName,
        deepLinkPath: `/admin/matches/${matchId}`,
        payload: {
          ...basePayload,
          kickoffDate: String(locked.kickoffDate),
          field: fieldName,
          overrideValue: currentStr,
          revertedBy: changedBy,
        },
      }, tx);
    } catch (error) {
      log.warn({ err: error, matchId, fieldName }, "Failed to emit override.reverted event");
    }

    // A revert IS a field change — emit the corresponding domain event
    // so watch rules and urgency classification treat it the same as a manual edit.
    const isScheduleField = fieldName === "kickoffDate" || fieldName === "kickoffTime";
    const isVenueField = fieldName === "venueId";

    if (isScheduleField && currentStr !== remoteStr) {
      try {
        await publishDomainEvent({
          type: EVENT_TYPES.MATCH_SCHEDULE_CHANGED,
          source: "manual",
          actor: changedBy,
          entityType: "match",
          entityId: matchId,
          entityName,
          deepLinkPath: `/admin/matches/${matchId}`,
          payload: {
            ...basePayload,
            leagueName: "",
            kickoffDate: String(fieldName === "kickoffDate" ? (remoteValue ?? locked.kickoffDate) : locked.kickoffDate),
            changes: [{ field: fieldName, oldValue: currentStr, newValue: remoteStr }],
          },
        }, tx);
      } catch (error) {
        log.warn({ err: error, matchId, fieldName }, "Failed to emit schedule changed on override release");
      }
    }

    if (isVenueField && currentStr !== remoteStr) {
      try {
        await publishDomainEvent({
          type: EVENT_TYPES.MATCH_VENUE_CHANGED,
          source: "manual",
          actor: changedBy,
          entityType: "match",
          entityId: matchId,
          entityName,
          deepLinkPath: `/admin/matches/${matchId}`,
          payload: {
            ...basePayload,
            leagueName: "",
            oldVenueId: currentStr ? Number(currentStr) : null,
            oldVenueName: null,
            newVenueId: remoteStr ? Number(remoteStr) : null,
            newVenueName: null,
          },
        }, tx);
      } catch (error) {
        log.warn({ err: error, matchId, fieldName }, "Failed to emit venue changed on override release");
      }
    }

    // Re-query within transaction for full response
    return buildDetailResponse(tx, matchId);
  });
  return withHallCoverage(detail);
}
