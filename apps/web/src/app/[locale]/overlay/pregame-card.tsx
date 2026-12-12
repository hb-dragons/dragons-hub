"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { clubDayAnchor } from "@dragons/shared";
import type { BroadcastMatch } from "@dragons/shared";
import { formatGermanDateTime } from "@/lib/german-dates";
import { LogoCap } from "./score-bug";

/**
 * The score bug before tip-off: same place, same box and same cells, so going
 * live changes what the cells show and nothing else. The strip keeps the crest
 * caps, the team panels and the hanging centre tab; the tab holds the tip-off
 * time where the score will be, and the cell on the right holds the date and
 * league where the clock and shot clock will be.
 *
 * Every width below mirrors score-bug.tsx. Change them together.
 */
export function PregameCard({ match }: { match: BroadcastMatch }) {
  const locale = useLocale();
  const t = useTranslations("broadcast.overlay");
  const dateLabel = useMemo(
    () => formatDate(locale, match.kickoffDate),
    [locale, match.kickoffDate],
  );
  const time = match.kickoffTime.slice(0, 5);

  return (
    <div
      className="absolute drop-shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
      style={{ zoom: 2 }}
    >
      <div className="flex items-stretch justify-center font-display">
        <div className="flex h-20 items-stretch overflow-hidden rounded-md bg-surface-low">
          <LogoCap team={match.home} />
          <TeamPanel team={match.home} />
          <div className="flex items-start gap-2">
            {/* Width: 2 x w-20 score cells + 2 x gap-4 + the w-0.5 divider + px-4.
                Height: what the score tab measures (75px). */}
            <div className="flex h-[4.6875rem] w-[calc(10rem+2rem+0.125rem+2rem)] flex-col items-center justify-center rounded-b-xl bg-surface-highest px-4 py-1.5">
              <span className="text-[2.7rem] font-black leading-[0.85] tabular-nums text-white">
                {time}
              </span>
              <span className="mt-1.5 text-[0.5rem] font-bold uppercase leading-none tracking-[0.2em] text-white/80">
                {t("tipOff")}
              </span>
            </div>
          </div>
          <TeamPanel team={match.guest} />
          <LogoCap team={match.guest} />
        </div>
        <div className="flex items-center justify-center">
          {/* Clock cell (w-28) plus the part of the shot-clock cap (w-12) that
              sticks out past its -ml-4 overlap; as tall as the clock cell. */}
          <div className="flex h-[4.25rem] w-36 shrink-0 flex-col justify-center gap-1 rounded-r-lg bg-surface-lowest px-4 py-2">
            <span className="whitespace-nowrap text-base font-black leading-none">
              {dateLabel}
            </span>
            {match.league && (
              <span className="line-clamp-2 text-[0.5625rem] font-bold uppercase leading-tight tracking-wide text-muted-foreground">
                {match.league.name}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TeamPanel({ team }: { team: BroadcastMatch["home"] }) {
  const t = useTranslations("broadcast.overlay");
  // Our own team is "Dragons" on air: the federation name ("Hanover Basketball
  // Dragons 3") is long and says nothing the crest does not.
  const name = team.isOwnClub ? t("ownClubName") : team.name;
  return (
    <div className="relative mt-4 flex w-28 shrink-0 flex-col items-center px-3">
      <div className="text-4xl font-bold italic leading-none tracking-tight text-white">
        {team.abbr}
      </div>
      {/* Where the foul and timeout pips sit once the game is live. */}
      <div className="absolute bottom-1.5 left-1 right-1 line-clamp-2 text-balance text-center text-[0.5rem] font-semibold uppercase leading-[1.15] tracking-wide text-white/80">
        {name}
      </div>
    </div>
  );
}

function formatDate(locale: string, isoDate: string): string {
  const day = clubDayAnchor(isoDate);
  if (Number.isNaN(day.getTime())) return isoDate;
  return formatGermanDateTime(locale, day, {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}
