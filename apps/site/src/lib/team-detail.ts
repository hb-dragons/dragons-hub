/**
 * Static helpers for the team detail page (`/teams/[slug]`), ported from
 * dragons-app `app/components/teams/TeamTrainer.vue`: the legacy overlay showed
 * the trainer's name over their portrait.
 *
 * The coach now comes from the Hub rather than the CMS (ADR 0008): the page
 * looks the team's staff up by federation permanent id (src/lib/team-staff.ts)
 * and this shapes the head coach into what the hero renders. The portrait is a
 * plain API URL, so it carries no blurhash — BlurImage falls back to a solid
 * placeholder, the same as for any CMS upload without one.
 */

import { mediaUrl, type SiteImage } from "./media";
import type { SiteStaffMember } from "./team-staff";

interface MediaLike {
  url?: string | null | undefined;
  blurhash?: string | null | undefined;
  alt?: string | null | undefined;
}

/**
 * A populated CMS media doc as a renderable {@link SiteImage}, its URL
 * resolved against the CMS base (src/lib/media.ts rules). Null when the
 * relation is empty or the upload has no URL — callers fall back to the club
 * banner, like the legacy UiBannerImage.
 */
export function toSiteImage(
  media: MediaLike | null | undefined,
  base: string | undefined,
): SiteImage | null {
  const url = mediaUrl(media?.url, base);
  if (url === null) return null;
  return { url, blurhash: media?.blurhash, alt: media?.alt };
}

export interface TrainerDisplay {
  name: string;
  image: SiteImage | null;
  /** True for a Co-Trainer; the hero labels them "Co-Coach" instead of "Coach". */
  assistant: boolean;
}

/** The Hub's role value for an assistant coach (`TEAM_STAFF_ROLES` in @dragons/shared). */
const CO_TRAINER_ROLE = "co_trainer";

/** How many coaches the hero has room for: one panel each beside the team photo. */
const HERO_TRAINER_LIMIT = 2;

/**
 * The coaches the detail page's hero shows, head coach first: the API orders
 * Trainer before Co-Trainer. Empty when the team has none (the hero then shows
 * one panel with the plain "Trainer" title, legacy behavior). A team with more
 * coaches than the hero has panels shows the first two; all of them are listed
 * on /dragons/team. A coach without a portrait keeps the name and falls back
 * to the club banner.
 */
export function heroTrainers(
  staff: readonly SiteStaffMember[] | null | undefined,
): TrainerDisplay[] {
  return (staff ?? []).slice(0, HERO_TRAINER_LIMIT).map((coach) => ({
    name: coach.name,
    image: coach.photoUrl === null ? null : { url: coach.photoUrl, alt: coach.name },
    assistant: coach.role === CO_TRAINER_ROLE,
  }));
}

/**
 * How the hero arranges its coach side:
 * - `stack`: two coaches share one column, one above the other.
 * - `column`: beside a portrait team photo a single coach (or the fallback
 *   panel of a team without one) fills the tall column on its own.
 * - `panel`: beside a landscape team photo a single coach keeps the legacy
 *   narrow panel.
 */
export type HeroCoachLayout = "stack" | "column" | "panel";

export function heroCoachLayout(portrait: boolean, coachCount: number): HeroCoachLayout {
  if (coachCount >= 2) return "stack";
  return portrait ? "column" : "panel";
}
