import type { FieldDiff } from "@dragons/shared";
import { normalizeTime } from "../sync/match-change-classifier";

/** Fields that can be overridden (values written directly to matches table + match_overrides row) */
export const OVERRIDABLE_FIELDS = [
  "kickoffDate",
  "kickoffTime",
  "isForfeited",
  "isCancelled",
  // The venue picked in the editor. Overridable so the sync does not put the
  // federation's venue back on the next unrelated change; its free-text
  // companion `venueNameOverride` stays local-only.
  "venueId",
  "homeScore",
  "guestScore",
  "homeHalftimeScore",
  "guestHalftimeScore",
  "homeQ1", "guestQ1", "homeQ2", "guestQ2",
  "homeQ3", "guestQ3", "homeQ4", "guestQ4",
  // Periods 5-8 apply to the "achtel" format.
  "homeQ5", "guestQ5", "homeQ6", "guestQ6",
  "homeQ7", "guestQ7", "homeQ8", "guestQ8",
  "homeOt1", "guestOt1", "homeOt2", "guestOt2",
] as const;

/** Fields that are local-only (no remote counterpart) */
export const LOCAL_ONLY_FIELDS = [
  "venueNameOverride",
  "anschreiber",
  "zeitnehmer",
  "shotclock",
  "internalNotes",
  "publicComment",
] as const;


/** Minimal shape needed by computeDiffs — avoids coupling to the full DB row type. */
export interface DiffInput {
  kickoffDate: string;
  kickoffTime: string;
  venueNameOverride: string | null;
  venueName: string | null;
  isForfeited: boolean;
  isCancelled: boolean;
  anschreiber: string | null;
  zeitnehmer: string | null;
  shotclock: string | null;
  internalNotes: string | null;
  publicComment: string | null;
  homeScore?: number | null;
  guestScore?: number | null;
  homeHalftimeScore?: number | null;
  guestHalftimeScore?: number | null;
  homeQ1?: number | null; guestQ1?: number | null;
  homeQ2?: number | null; guestQ2?: number | null;
  homeQ3?: number | null; guestQ3?: number | null;
  homeQ4?: number | null; guestQ4?: number | null;
  homeOt1?: number | null; guestOt1?: number | null;
  homeOt2?: number | null; guestOt2?: number | null;
}

/** Overridable score fields the federation payload carries, with their diff labels. */
const SCORE_DIFF_FIELDS = [
  ["homeScore", "Home score"],
  ["guestScore", "Guest score"],
  ["homeHalftimeScore", "Home halftime"],
  ["guestHalftimeScore", "Guest halftime"],
  ["homeQ1", "Home Q1"], ["guestQ1", "Guest Q1"],
  ["homeQ2", "Home Q2"], ["guestQ2", "Guest Q2"],
  ["homeQ3", "Home Q3"], ["guestQ3", "Guest Q3"],
  ["homeQ4", "Home Q4"], ["guestQ4", "Guest Q4"],
  ["homeOt1", "Home OT1"], ["guestOt1", "Guest OT1"],
  ["homeOt2", "Home OT2"], ["guestOt2", "Guest OT2"],
] as const;

export function computeDiffs(
  row: DiffInput,
  overriddenFields: string[],
  remoteSnapshot?: Record<string, unknown> | null,
  /**
   * Name of the venue the federation has on record. `undefined` means the
   * caller could not tell, and the joined `venueName` stands in — correct as
   * long as `venueId` is not overridden.
   */
  officialVenueName?: string | null,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];

  // Override diffs — compare effective value vs remote snapshot value
  const venueOverridden = overriddenFields.includes("venueId");
  const overridePairs: {
    field: string;
    label: string;
    effective: string | number | boolean | null;
    remote: string | number | boolean | null;
  }[] = [
    { field: "kickoffDate", label: "Date", effective: row.kickoffDate, remote: remoteSnapshot?.kickoffDate as string ?? row.kickoffDate },
    // The column reads back as "19:30:00", the snapshot holds "19:30".
    { field: "kickoffTime", label: "Time", effective: normalizeTime(row.kickoffTime), remote: normalizeTime(remoteSnapshot?.kickoffTime as string ?? row.kickoffTime) },
    {
      field: "venue",
      label: "Venue",
      effective: row.venueNameOverride ?? (venueOverridden ? row.venueName : null),
      // An overridden venue whose official counterpart is unknown must not
      // fall back to the joined name: that is the local pick itself.
      remote: officialVenueName !== undefined
        ? officialVenueName
        : (venueOverridden ? null : row.venueName),
    },
    { field: "isForfeited", label: "Forfeited", effective: row.isForfeited, remote: remoteSnapshot?.isForfeited as boolean ?? row.isForfeited },
    { field: "isCancelled", label: "Cancelled", effective: row.isCancelled, remote: remoteSnapshot?.isCancelled as boolean ?? row.isCancelled },
  ];

  for (const pair of overridePairs) {
    const isOverridden = pair.field === "venue" ? venueOverridden : overriddenFields.includes(pair.field);
    const isVenueWithValue = pair.field === "venue" && pair.effective != null;

    if (!isOverridden && !isVenueWithValue) continue;

    const remoteStr = pair.remote == null ? null : String(pair.remote);
    const effectiveStr = pair.effective == null ? null : String(pair.effective);
    diffs.push({
      field: pair.field,
      label: pair.label,
      remoteValue: remoteStr,
      localValue: effectiveStr,
      status: remoteStr === effectiveStr ? "synced" : "diverged",
    });
  }

  // Overridden scores. A field the snapshot does not carry (a legacy snapshot)
  // has no official value to compare against, so it gets no row.
  for (const [field, label] of SCORE_DIFF_FIELDS) {
    if (!overriddenFields.includes(field) || !remoteSnapshot || !(field in remoteSnapshot)) continue;
    const remote = remoteSnapshot[field];
    const local = row[field];
    const remoteStr = remote == null ? null : String(remote);
    const localStr = local == null ? null : String(local);
    diffs.push({
      field,
      label,
      remoteValue: remoteStr,
      localValue: localStr,
      status: remoteStr === localStr ? "synced" : "diverged",
    });
  }

  const operationalFields: { field: string; label: string; value: string | null }[] = [
    { field: "anschreiber", label: "Anschreiber", value: row.anschreiber },
    { field: "zeitnehmer", label: "Zeitnehmer", value: row.zeitnehmer },
    { field: "shotclock", label: "Shotclock", value: row.shotclock },
    { field: "internalNotes", label: "Internal Notes", value: row.internalNotes },
    { field: "publicComment", label: "Public Comment", value: row.publicComment },
  ];

  for (const op of operationalFields) {
    if (op.value != null) {
      diffs.push({
        field: op.field,
        label: op.label,
        remoteValue: null,
        localValue: op.value,
        status: "local-only",
      });
    }
  }

  return diffs;
}
