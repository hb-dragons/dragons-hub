import { useEffect, useSyncExternalStore } from "react";
import { teamFilterStore } from "@/lib/schedule/team-filter-store";
import type { TeamSelection } from "@/lib/schedule/team-filter";

/**
 * The Spielplan's team selection and its setter. The screen and the sheet both
 * call this, so a tile toggled in the sheet re-renders the list behind it.
 */
export function useTeamFilter(): { selection: TeamSelection; setSelection: (next: TeamSelection) => void } {
  const selection = useSyncExternalStore(
    teamFilterStore.subscribe,
    teamFilterStore.getSnapshot,
    teamFilterStore.getSnapshot,
  );

  useEffect(() => {
    void teamFilterStore.hydrate();
  }, []);

  return { selection, setSelection: teamFilterStore.set };
}
