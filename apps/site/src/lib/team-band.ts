/**
 * Layout helpers for the portrait team photos (4:5, shot 2026): the angled
 * bands on the teams index and the orientation switch on the detail hero.
 * Consumed from .astro frontmatter, which knip's ignore list hides from the
 * reference graph.
 */

/** Tiles per band on wide screens — Damen/Herren fill one, the youth teams the next. */
const BAND_SIZE = 5;

/**
 * Splits the teams into bands of at most `perRow`, balanced so the last band
 * is never a lone leftover: 6 teams become 3 + 3 rather than 5 + 1, and 11
 * become 4 + 4 + 3 rather than 5 + 5 + 1. Order is preserved.
 * @public
 */
export function bandRows<T>(items: readonly T[], perRow: number = BAND_SIZE): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(perRow));
  const rowCount = Math.ceil(items.length / size);
  const perBand = Math.ceil(items.length / rowCount);
  const rows: T[][] = [];
  for (let start = 0; start < items.length; start += perBand) {
    rows.push(items.slice(start, start + perBand));
  }
  return rows;
}

/** Which edges of a band tile are cut diagonally. */
export type BandEdge = "none" | "right" | "both" | "left";

/**
 * The first tile keeps its straight left edge, the last its straight right
 * edge, the ones between are cut on both sides. A band of one is not cut.
 * @public
 */
export function bandEdge(index: number, count: number): BandEdge {
  if (count <= 1) return "none";
  if (index === 0) return "right";
  if (index === count - 1) return "left";
  return "both";
}

/**
 * True for an upload that is taller than it is wide. Unknown dimensions count
 * as landscape, the format every photo had before the 2026 shoot, so a media
 * doc without them keeps the layout it always had.
 * @public
 */
export function isPortrait(
  media: { width?: number | null | undefined; height?: number | null | undefined } | null | undefined,
): boolean {
  const width = media?.width;
  const height = media?.height;
  if (width == null || height == null) return false;
  return height > width;
}
