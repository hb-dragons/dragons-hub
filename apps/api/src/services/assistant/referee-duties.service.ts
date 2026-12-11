import { clubWeekdayName, todayInClubZone } from "@dragons/shared";
import type { ClubWeekday, RefereeGameListItem } from "@dragons/shared";
import { getVisibleRefereeGames } from "../referee/referee-game-visibility.service";

/**
 * A referee's duties for the assistant: their own upcoming games and the open
 * slots they could take. It reads through the referee hub's own visibility
 * service with the referee's id, so it lists exactly what the hub shows that
 * referee, withdrawn (tombstoned) games included in neither. Read-only: there
 * is no path from here to taking or dropping a slot.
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
/** Games read from the hub at once; a referee is never on more than this. */
const HUB_WINDOW = 200;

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
  openLimit: number = OPEN_SLOTS_LIMIT,
): Promise<RefereeDuties> {
  const { items } = await getVisibleRefereeGames(refereeId, {
    limit: HUB_WINDOW,
    offset: 0,
    dateFrom: todayInClubZone(now),
  });

  const myGames = items.flatMap((g) =>
    g.mySlot === null ? [] : [{ ...toDutyGame(g), slot: slotName(g.mySlot) }],
  );
  const open = items.filter((g) => g.mySlot === null && g.claimableSlots.length > 0);
  return {
    myGames,
    openSlots: open
      .slice(0, openLimit)
      .map((g) => ({ ...toDutyGame(g), slots: g.claimableSlots.map(slotName) })),
    moreOpenSlots: open.length > openLimit,
  };
}
