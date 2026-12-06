/**
 * The venue the federation has on record for a match, as an internal
 * `venues.id`, read from a remote version snapshot.
 *
 * - a number: that venue
 * - `null`: the federation names no venue
 * - `undefined`: the snapshot cannot say
 *
 * Snapshots written since `venueId` became overridable carry the resolved
 * `venueId` directly. Older ones only carry the raw `venueApiId`, which is
 * resolved through `lookupByApiId`. An older snapshot with a null
 * `venueApiId` is ambiguous (no venue, or the detail fetch failed on the run
 * that wrote it), so it counts as "cannot say" instead of "no venue".
 */
export function officialVenueFromSnapshot(
  snapshot: Record<string, unknown> | null | undefined,
  lookupByApiId: (apiId: number) => number | undefined,
): number | null | undefined {
  if (!snapshot) return undefined;
  if ("venueId" in snapshot) {
    const id = snapshot.venueId;
    return typeof id === "number" ? id : null;
  }
  const apiId = snapshot.venueApiId;
  return typeof apiId === "number" ? lookupByApiId(apiId) : undefined;
}
