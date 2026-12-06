import { localStorage } from "@/lib/local-storage";
import { parseStoredSelection, type TeamSelection } from "./team-filter";

/** AsyncStorage key for the Spielplan's team selection. */
export const TEAM_FILTER_KEY = "schedule:teamFilter";

/**
 * The Spielplan's team selection, shared between the screen and its sheet.
 *
 * The sheet is a route, and route params are strings handed over once — but
 * the list behind the sheet has to follow every tile as it is toggled. So the
 * selection lives here, outside both components, and each reads it through
 * `useTeamFilter` (`useSyncExternalStore`).
 */
const EMPTY: TeamSelection = [];

let selection: TeamSelection = EMPTY;
let hydration: Promise<void> | null = null;
/** Set once the user picks something, so a slow first read cannot overwrite it. */
let touched = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export const teamFilterStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getSnapshot(): TeamSelection {
    return selection;
  },

  /** Read the stored selection once per app run. Safe to call from every mount. */
  hydrate(): Promise<void> {
    hydration ??= localStorage
      .getItem(TEAM_FILTER_KEY)
      .then((raw) => {
        if (touched) return;
        const stored = parseStoredSelection(raw);
        if (stored.length === 0) return;
        selection = stored;
        emit();
      })
      // A failed read is "no stored selection": the list shows every team.
      .catch(() => {});
    return hydration;
  },

  set(next: TeamSelection): void {
    touched = true;
    selection = next.length === 0 ? EMPTY : next;
    emit();
    void localStorage.setItem(TEAM_FILTER_KEY, JSON.stringify(selection)).catch(() => {});
  },
};
