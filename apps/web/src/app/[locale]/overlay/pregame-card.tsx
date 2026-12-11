"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { clubDayAnchor } from "@dragons/shared";
import type { BroadcastMatch } from "@dragons/shared";
import { formatGermanDateTime } from "@/lib/german-dates";

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function logoUrl(clubId: number): string {
  return `${apiBase}/public/assets/clubs/${clubId}.webp`;
}

/**
 * Lower-third strip shown before tip-off. It shares the score bug's height,
 * surfaces and hanging centre tab, so going live swaps the centre of the
 * graphic instead of replacing it with a different one.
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
    // `dark` pins the surface tokens: the graphic sits on a video picture and
    // must not follow the viewer's (or OBS's) light colour scheme.
    <div className="dark absolute bottom-[8vh] left-1/2 w-[min(1040px,92vw)] -translate-x-1/2 font-display drop-shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
      <div className="flex h-28 items-stretch overflow-hidden rounded-md bg-surface-low">
        <ColorEdge color={match.home.color} />
        <TeamSide team={match.home} side="left" />
        <div className="mb-3.5 flex w-[230px] shrink-0 flex-col items-center justify-center gap-1 rounded-b-2xl bg-surface-highest px-3">
          {match.league && (
            <span className="max-w-full truncate text-[0.625rem] font-bold uppercase tracking-[0.2em] text-white/80">
              {match.league.name}
            </span>
          )}
          <span className="text-[2.5rem] font-extrabold leading-none tabular-nums text-white">
            {time}
          </span>
          <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-white/80">
            {dateLabel} · {t("tipOff")}
          </span>
        </div>
        <TeamSide team={match.guest} side="right" />
        <ColorEdge color={match.guest.color} />
      </div>
    </div>
  );
}

function ColorEdge({ color }: { color: string }) {
  return <div aria-hidden className="w-1.5 shrink-0" style={{ background: color }} />;
}

function TeamSide({
  team,
  side,
}: {
  team: BroadcastMatch["home"];
  side: "left" | "right";
}) {
  const t = useTranslations("broadcast.overlay");
  // Our own team is "Dragons" on air: the federation name ("Hanover Basketball
  // Dragons 3") is long and says nothing the crest does not.
  const name = team.isOwnClub ? t("ownClubName") : team.name;
  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-[18px] px-6 ${
        side === "right" ? "flex-row-reverse text-right" : "text-left"
      }`}
    >
      {/* Every crest gets the same white plate, so a square crest with its own
          background and a cut-out one read at the same size. */}
      <img
        src={logoUrl(team.clubId)}
        alt=""
        className="size-[76px] shrink-0 rounded-xl bg-white object-contain p-1.5"
      />
      <div className="line-clamp-2 text-balance text-[1.4375rem] font-extrabold uppercase italic leading-[1.08] tracking-tight text-white">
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
