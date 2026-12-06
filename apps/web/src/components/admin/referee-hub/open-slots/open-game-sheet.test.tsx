// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import useSWR from "swr";

vi.mock("next-intl", () => ({
  useTranslations: () => (k: string, v?: Record<string, unknown>) =>
    k === "matchup" && v ? `${v.home} vs ${v.guest}` : k === "slot.label" && v ? `SR${v.n}` : k,
  useLocale: () => "de",
  useFormatter: () => ({ dateTime: (d: Date) => d.toISOString().slice(0, 10) }),
}));

const globalMutate = vi.fn();
vi.mock("swr", async (importActual) => {
  const actual = await importActual<typeof import("swr")>();
  return {
    ...actual,
    default: vi.fn(actual.default),
    useSWRConfig: () => ({ mutate: globalMutate }),
  };
});

// Stand in for the assignment UI: one button that reports "the slot changed".
vi.mock("./slot-card", () => ({
  SlotCard: ({ slotNumber, onChange }: { slotNumber: number; onChange: () => void }) => (
    <button type="button" onClick={onChange}>{`change-sr${slotNumber}`}</button>
  ),
}));

import { OpenGameSheet } from "./open-game-sheet";

const GAME = {
  id: 1,
  apiMatchId: 500,
  kickoffDate: "2026-05-24",
  kickoffTime: "18:00",
  leagueShort: "OL",
  matchNo: "42",
  homeTeamName: "Dragons",
  guestTeamName: "Bears",
  venueName: "Sporthalle Nord",
  venueCity: "Hamburg",
  sr1Status: "open",
  sr2Status: "open",
  sr1Name: null,
  sr2Name: null,
  sr1RefereeApiId: null,
  sr2RefereeApiId: null,
  sr1OurClub: true,
  sr2OurClub: true,
  isHomeGame: true,
  homeTeamCustomName: null,
  guestTeamCustomName: null,
};

describe("<OpenGameSheet>", () => {
  beforeEach(() => {
    vi.mocked(useSWR).mockReset();
    globalMutate.mockReset();
  });
  afterEach(cleanup);

  it("shows a loading affordance instead of flashing 'game not found' on every click", () => {
    vi.mocked(useSWR).mockReturnValue({
      data: undefined,
      error: undefined,
      isLoading: true,
      mutate: vi.fn(),
    } as never);

    render(<OpenGameSheet gameId={500} onClose={() => {}} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("detail.notFound")).not.toBeInTheDocument();
  });

  it("renders an error state with retry when the game fails to load", () => {
    const mutate = vi.fn();
    vi.mocked(useSWR).mockReturnValue({
      data: undefined,
      error: new Error("down"),
      isLoading: false,
      mutate,
    } as never);

    render(<OpenGameSheet gameId={500} onClose={() => {}} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("detail.notFound")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /tryAgain/i }));
    expect(mutate).toHaveBeenCalled();
  });

  it("still reports 'not found' when the API confirms the game is gone", () => {
    vi.mocked(useSWR).mockReturnValue({
      data: null,
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);

    render(<OpenGameSheet gameId={500} onClose={() => {}} />);
    expect(screen.getByText("detail.notFound")).toBeInTheDocument();
  });

  it("names the matchup and the venue", () => {
    vi.mocked(useSWR).mockReturnValue({
      data: GAME,
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);

    render(<OpenGameSheet gameId={500} onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "Dragons vs Bears" })).toBeInTheDocument();
    expect(screen.getByText("agenda.home · Sporthalle Nord, Hamburg")).toBeInTheDocument();
  });

  it("refreshes the open-games list, not just the detail, after an assignment", () => {
    const mutate = vi.fn();
    vi.mocked(useSWR).mockReturnValue({
      data: GAME,
      error: undefined,
      isLoading: false,
      mutate,
    } as never);

    render(<OpenGameSheet gameId={500} onClose={() => {}} />);
    fireEvent.click(screen.getByText("change-sr1"));

    expect(mutate).toHaveBeenCalled();
    expect(globalMutate).toHaveBeenCalled();

    // The global revalidation must cover the list keys the agenda uses,
    // otherwise it keeps showing "SR1 open" after the assignment.
    const matcher = globalMutate.mock.calls[0]![0] as (key: unknown) => boolean;
    expect(matcher("/referee/games?status=active&limit=200&offset=0&slotStatus=open")).toBe(true);
    expect(matcher("/admin/referees?scope=own")).toBe(false);
  });

  it("stays closed without a game and asks for none", () => {
    render(<OpenGameSheet gameId={null} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useSWR).not.toHaveBeenCalled();
  });

  it("closes through onClose", () => {
    vi.mocked(useSWR).mockReturnValue({ data: GAME, error: undefined, isLoading: false, mutate: vi.fn() } as never);
    const onClose = vi.fn();
    render(<OpenGameSheet gameId={500} onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(onClose).toHaveBeenCalled();
  });

  it("shows the other club's slot read-only instead of offering candidates", () => {
    vi.mocked(useSWR).mockReturnValue({
      data: { ...GAME, sr2OurClub: false, sr2Name: "Jonas Krüger" },
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);

    render(<OpenGameSheet gameId={500} onClose={() => {}} />);

    expect(screen.getByText("change-sr1")).toBeInTheDocument();
    expect(screen.queryByText("change-sr2")).not.toBeInTheDocument();
    expect(screen.getByText("detail.otherClub · Jonas Krüger")).toBeInTheDocument();
  });
});
