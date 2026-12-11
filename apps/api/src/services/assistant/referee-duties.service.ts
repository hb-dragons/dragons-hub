import { eq } from "drizzle-orm";
import { referees } from "@dragons/db/schema";
import { clubWeekdayName, todayInClubZone } from "@dragons/shared";
import type { ClubWeekday, RefereeGameListItem } from "@dragons/shared";
import { getDb } from "../../config/database";
import { getVisibleRefereeGames } from "../referee/referee-game-visibility.service";

/**
 * A referee's duties for the assistant: their own upcoming games and the open
 * slots they could take. Both read through the referee hub's visibility
 * service with the referee's id, so the open slots are the ones the hub would
 * let this referee claim (their assignment rules applied), and a withdrawn
 * (tombstoned) game shows in neither list. The hub also lists games whose
 * free slot this referee may not take; those are left out here, since the
 * question is what they can take. Read-only: there is no path from here to
 * taking or dropping a slot.
 */

type Slot = "SR1" | "SR2";

interface DutyGame {
  date: string;
  weekday: ClubWeekday | null;
  time: string;
  home: string;
  guest: string;
  league: string | null;
  venue: string | null;
}

interface RefereeDuties {
  myGames: (DutyGame & { slot: Slot })[];
  openSlots: (DutyGame & { slots: Slot[] })[];
  moreOpenSlots: boolean;
}

const OPEN_SLOTS_LIMIT = 15;
/** Open games read from the hub at once; `moreOpenSlots` says when there are more. */
const HUB_WINDOW = 200;
/** Own upcoming games read at once: more than a referee is ever on. */
const MY_GAMES_LIMIT = 100;

const slotName = (n: 1 | 2): Slot => (n === 1 ? "SR1" : "SR2");

function toDutyGame(g: RefereeGameListItem): DutyGame {
  return {
    date: g.kickoffDate,
    weekday: clubWeekdayName(g.kickoffDate),
    time: g.kickoffTime.slice(0, 5),
    home: g.homeTeamCustomName ?? g.homeTeamName,
    guest: g.guestTeamCustomName ?? g.guestTeamName,
    league: g.leagueName,
    venue: [g.venueName, g.venueCity].filter(Boolean).join(", ") || null,
  };
}

export async function getRefereeDuties(
  refereeId: number,
  now: Date = new Date(),
  window: { openLimit: number; hubWindow: number } = {
    openLimit: OPEN_SLOTS_LIMIT,
    hubWindow: HUB_WINDOW,
  },
): Promise<RefereeDuties> {
  const { openLimit } = window;
  const dateFrom = todayInClubZone(now);
  const [referee] = await getDb()
    .select({ apiId: referees.apiId })
    .from(referees)
    .where(eq(referees.id, refereeId));
  if (!referee) return { myGames: [], openSlots: [], moreOpenSlots: false };

  // Two reads, so a season full of open games can never push the referee's
  // own games out of the window.
  const [mine, { items, hasMore }] = await Promise.all([
    getVisibleRefereeGames(refereeId, {
      limit: MY_GAMES_LIMIT,
      offset: 0,
      dateFrom,
      assignedRefereeApiId: referee.apiId,
    }),
    getVisibleRefereeGames(refereeId, { limit: window.hubWindow, offset: 0, dateFrom }),
  ]);

  const myGames = mine.items.flatMap((g) =>
    g.mySlot === null ? [] : [{ ...toDutyGame(g), slot: slotName(g.mySlot) }],
  );
  const claimable = items.filter((g) => g.mySlot === null && g.claimableSlots.length > 0);
  return {
    myGames,
    openSlots: claimable
      .slice(0, openLimit)
      .map((g) => ({ ...toDutyGame(g), slots: g.claimableSlots.map(slotName) })),
    moreOpenSlots: claimable.length > openLimit || hasMore,
  };
}
