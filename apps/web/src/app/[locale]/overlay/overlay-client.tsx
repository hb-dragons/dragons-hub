"use client";

import { useEffect, useRef, useState } from "react";
import type { BroadcastState } from "@dragons/shared";
import { PregameCard } from "./pregame-card";
import { ScoreBug } from "./score-bug";
import { interpolate, shouldDim, type ClockAnchor } from "./clock-interpolation";

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface Props {
  deviceId: string;
  initial: BroadcastState | null;
  /**
   * Hold every update back by this many milliseconds. The camera picture
   * reaches OBS seconds after the moment it shows (encoder, uplink, relay),
   * while the scoreboard feed arrives at once; the delay lines the two up.
   */
  delayMs?: number;
}

function anchorFrom(state: BroadcastState | null): ClockAnchor | null {
  const s = state?.scoreboard;
  if (!s) return null;
  return {
    clockMs: s.clockMs,
    clockText: s.clockText,
    clockRunning: s.clockRunning,
    anchorAt: performance.now(),
  };
}

export function OverlayClient({ deviceId, initial, delayMs = 0 }: Props) {
  const [state, setState] = useState<BroadcastState | null>(initial);
  const anchorRef = useRef<ClockAnchor | null>(null);
  // performance.now() is impure, so it is read only in effects / event handlers
  // and surfaced to render as state. The interval bumps it ~10x/s.
  const [now, setNow] = useState(0);

  // Seed the anchor from the server-rendered initial snapshot (effect, not
  // render, so the impure performance.now() inside anchorFrom is allowed).
  useEffect(() => {
    anchorRef.current = anchorFrom(initial);
    setNow(performance.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once on mount
  }, []);

  // ~100ms loop advancing the interpolated clocks.
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!deviceId) return;
    const url = `${apiBase}/public/broadcast/stream?deviceId=${encodeURIComponent(
      deviceId,
    )}`;
    const es = new EventSource(url);
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const apply = (next: BroadcastState) => {
      // Re-anchor when the update is shown (timer / event handler — impure
      // now() allowed here) so the next render interpolates from the fresh
      // value, no stale frame.
      anchorRef.current = anchorFrom(next);
      setNow(performance.now());
      setState(next);
    };
    const onSnapshot = (ev: MessageEvent) => {
      let next: BroadcastState;
      try {
        next = JSON.parse(ev.data) as BroadcastState;
      } catch {
        return; // discard
      }
      if (delayMs <= 0) {
        apply(next);
        return;
      }
      // Every update waits the same time, so order and spacing are kept.
      const id = setTimeout(() => {
        pending.delete(id);
        apply(next);
      }, delayMs);
      pending.add(id);
    };
    es.addEventListener("snapshot", onSnapshot);
    return () => {
      es.removeEventListener("snapshot", onSnapshot);
      es.close();
      for (const id of pending) clearTimeout(id);
    };
  }, [deviceId, delayMs]);

  if (!state || state.phase === "idle") {
    // OBS source stays loaded but invisible.
    return null;
  }

  if (state.phase === "pregame" && state.match) {
    return <PregameCard match={state.match} />;
  }

  if (state.phase === "live" && state.match && state.scoreboard) {
    const anchor = anchorRef.current;
    // Only the game clock advances locally; the shot clock is the server's.
    const clockText = anchor ? interpolate(anchor, now) : null;
    const stale = shouldDim(state.stale, anchor, now);
    const scoreboard =
      clockText !== null ? { ...state.scoreboard, clockText } : state.scoreboard;
    return <ScoreBug match={state.match} scoreboard={scoreboard} stale={stale} />;
  }
  return null;
}
