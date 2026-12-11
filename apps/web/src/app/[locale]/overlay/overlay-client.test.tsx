// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { OverlayClient } from "./overlay-client";

vi.mock("./pregame-card", () => ({
  PregameCard: () => <div data-testid="pregame">PRE</div>,
}));
let lastClockText = "";
let lastShotClockText = "";
vi.mock("./score-bug", () => ({
  ScoreBug: ({
    scoreboard,
  }: {
    scoreboard: { clockText: string; shotClockText: string };
  }) => {
    lastClockText = scoreboard.clockText;
    lastShotClockText = scoreboard.shotClockText;
    return <div data-testid="bug">{scoreboard.clockText}</div>;
  },
}));

let emitSnapshot: ((data: string) => void) | null = null;
class MockEventSource {
  addEventListener(_type: string, listener: (ev: MessageEvent) => void) {
    emitSnapshot = (data) => listener({ data } as MessageEvent);
  }
  removeEventListener() {}
  close() {}
}
globalThis.EventSource = MockEventSource as unknown as typeof EventSource;

function liveState(clockRunning: boolean) {
  return {
    deviceId: "d1",
    isLive: true,
    phase: "live" as const,
    match: {
      id: 1,
      kickoffDate: "2026-05-02",
      kickoffTime: "19:30:00",
      league: { id: 1, name: "Liga" },
      home: { name: "D", abbr: "DRA", color: "#000", clubId: 1 },
      guest: { name: "V", abbr: "VIS", color: "#fff", clubId: 2 },
    },
    scoreboard: {
      deviceId: "d1",
      scoreHome: 0,
      scoreGuest: 0,
      foulsHome: 0,
      foulsGuest: 0,
      timeoutsHome: 0,
      timeoutsGuest: 0,
      period: 1,
      clockText: "05:00",
      clockMs: 300_000,
      clockSeconds: 300,
      clockRunning,
      shotClock: 18,
      shotClockText: "18",
      shotClockRunning: false,
      timeoutActive: false,
      timeoutDuration: "",
      panelName: "d1",
      lastFrameAt: new Date().toISOString(),
      secondsSinceLastFrame: 0,
    },
    stale: false,
    startedAt: null,
    endedAt: null,
    updatedAt: new Date().toISOString(),
  };
}

describe("OverlayClient", () => {
  // Guard against a mid-test failure leaking fake timers / the performance.now
  // spy into sibling tests.
  //
  // `cleanup()` is load-bearing, not tidiness: OverlayClient runs a 100ms
  // setInterval to advance the interpolated clock, cleared only by its effect
  // teardown on unmount. Without this the interval outlives the test file and
  // fires after the environment is gone, throwing "window is not defined" —
  // which failed whole runs intermittently while every test passed.
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders nothing when phase=idle", () => {
    const { container } = render(
      <OverlayClient
        deviceId="d1"
        initial={{
          deviceId: "d1",
          isLive: false,
          phase: "idle",
          match: null,
          scoreboard: null,
          stale: false,
          startedAt: null,
          endedAt: null,
          updatedAt: new Date().toISOString(),
        }}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("renders pregame card when phase=pregame", () => {
    const { getByTestId } = render(
      <OverlayClient
        deviceId="d1"
        initial={{
          deviceId: "d1",
          isLive: true,
          phase: "pregame",
          match: {
            id: 1,
            kickoffDate: "2026-05-02",
            kickoffTime: "19:30:00",
            league: { id: 1, name: "Liga" },
            home: { name: "Dragons", abbr: "DRA", color: "#000", clubId: 42 },
            guest: { name: "Visitors", abbr: "VIS", color: "#fff", clubId: 99 },
          },
          scoreboard: null,
          stale: false,
          startedAt: null,
          endedAt: null,
          updatedAt: new Date().toISOString(),
        }}
      />,
    );
    expect(getByTestId("pregame")).toBeTruthy();
  });

  it("interpolates the game clock between events", async () => {
    vi.useFakeTimers();
    const nowRef = { v: 0 };
    vi.spyOn(performance, "now").mockImplementation(() => nowRef.v);
    render(<OverlayClient deviceId="d1" initial={liveState(true)} />);
    // Advance wall-clock and the interpolation interval together so that
    // performance.now() (mocked) tracks the fake timer clock.
    for (let i = 0; i < 21; i++) {
      nowRef.v += 100;
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(lastClockText).toBe("04:58");
    // The shot clock can be held while the game clock runs (24 after a basket),
    // so the overlay never counts it down on its own.
    expect(lastShotClockText).toBe("18");
  });

  describe("delay", () => {
    function scored(scoreHome: number) {
      const state = liveState(false);
      return JSON.stringify({
        ...state,
        scoreboard: { ...state.scoreboard, clockText: `S${scoreHome}` },
      });
    }

    it("shows an update at once without a delay", () => {
      vi.useFakeTimers();
      render(<OverlayClient deviceId="d1" initial={liveState(false)} />);
      act(() => emitSnapshot!(scored(2)));
      expect(lastClockText).toBe("S2");
    });

    it("holds each update back by the delay, in order", async () => {
      vi.useFakeTimers();
      render(<OverlayClient deviceId="d1" initial={liveState(false)} delayMs={6000} />);
      act(() => emitSnapshot!(scored(2)));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      act(() => emitSnapshot!(scored(4)));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4900);
      });
      // 5.9 s after the first update: still the server-rendered state.
      expect(lastClockText).toBe("05:00");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(lastClockText).toBe("S2");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(lastClockText).toBe("S4");
    });

    it("drops held updates on unmount", async () => {
      vi.useFakeTimers();
      const { unmount } = render(
        <OverlayClient deviceId="d1" initial={liveState(false)} delayMs={6000} />,
      );
      act(() => emitSnapshot!(scored(2)));
      unmount();
      lastClockText = "";
      await vi.advanceTimersByTimeAsync(7000);
      expect(lastClockText).toBe("");
    });

    it("ignores a malformed event", () => {
      vi.useFakeTimers();
      render(<OverlayClient deviceId="d1" initial={liveState(false)} delayMs={6000} />);
      act(() => emitSnapshot!("{not json"));
      expect(vi.getTimerCount()).toBe(1); // only the 100 ms clock loop
    });
  });
});
