import { beforeEach, describe, expect, it, vi } from "vitest";

const getItem = vi.fn<(key: string) => Promise<string | null>>();
const setItem = vi.fn<(key: string, value: string) => Promise<void>>();
vi.mock("@/lib/local-storage", () => ({
  localStorage: {
    getItem: (key: string) => getItem(key),
    setItem: (key: string, value: string) => setItem(key, value),
  },
}));

/** The store is module state, so each test loads its own copy. */
async function loadStore() {
  vi.resetModules();
  return import("./team-filter-store");
}

beforeEach(() => {
  getItem.mockReset().mockResolvedValue(null);
  setItem.mockReset().mockResolvedValue(undefined);
});

describe("teamFilterStore", () => {
  it("starts with no team selected", async () => {
    const { teamFilterStore } = await loadStore();
    expect(teamFilterStore.getSnapshot()).toEqual([]);
  });

  it("restores the stored selection and tells subscribers", async () => {
    getItem.mockResolvedValue("[100,300]");
    const { teamFilterStore, TEAM_FILTER_KEY } = await loadStore();
    const listener = vi.fn();
    teamFilterStore.subscribe(listener);

    await teamFilterStore.hydrate();

    expect(getItem).toHaveBeenCalledWith(TEAM_FILTER_KEY);
    expect(teamFilterStore.getSnapshot()).toEqual([100, 300]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reads storage once however many screens mount", async () => {
    const { teamFilterStore } = await loadStore();
    await Promise.all([teamFilterStore.hydrate(), teamFilterStore.hydrate()]);
    expect(getItem).toHaveBeenCalledTimes(1);
  });

  it("stays silent when nothing was stored", async () => {
    const { teamFilterStore } = await loadStore();
    const listener = vi.fn();
    teamFilterStore.subscribe(listener);
    await teamFilterStore.hydrate();
    expect(listener).not.toHaveBeenCalled();
  });

  it("shows every team when the stored read fails", async () => {
    getItem.mockRejectedValue(new Error("storage unavailable"));
    const { teamFilterStore } = await loadStore();
    await expect(teamFilterStore.hydrate()).resolves.toBeUndefined();
    expect(teamFilterStore.getSnapshot()).toEqual([]);
  });

  it("persists a new selection and tells subscribers", async () => {
    const { teamFilterStore, TEAM_FILTER_KEY } = await loadStore();
    const listener = vi.fn();
    teamFilterStore.subscribe(listener);

    teamFilterStore.set([100]);

    expect(teamFilterStore.getSnapshot()).toEqual([100]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledWith(TEAM_FILTER_KEY, "[100]");
  });

  it("persists clearing the selection", async () => {
    const { teamFilterStore, TEAM_FILTER_KEY } = await loadStore();
    teamFilterStore.set([100]);
    teamFilterStore.set([]);
    expect(teamFilterStore.getSnapshot()).toEqual([]);
    expect(setItem).toHaveBeenLastCalledWith(TEAM_FILTER_KEY, "[]");
  });

  it("keeps a pick made before the stored read came back", async () => {
    let resolveRead: (value: string | null) => void = () => {};
    getItem.mockReturnValue(new Promise((resolve) => (resolveRead = resolve)));
    const { teamFilterStore } = await loadStore();

    const hydrated = teamFilterStore.hydrate();
    teamFilterStore.set([300]);
    resolveRead("[100]");
    await hydrated;

    expect(teamFilterStore.getSnapshot()).toEqual([300]);
  });

  it("survives a failed write", async () => {
    setItem.mockRejectedValue(new Error("disk full"));
    const { teamFilterStore } = await loadStore();
    expect(() => teamFilterStore.set([100])).not.toThrow();
    expect(teamFilterStore.getSnapshot()).toEqual([100]);
  });

  it("stops telling a listener that unsubscribed", async () => {
    const { teamFilterStore } = await loadStore();
    const listener = vi.fn();
    const unsubscribe = teamFilterStore.subscribe(listener);
    unsubscribe();
    teamFilterStore.set([100]);
    expect(listener).not.toHaveBeenCalled();
  });
});
