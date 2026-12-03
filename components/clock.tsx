"use client";

import { useSyncExternalStore } from "react";
import { ago } from "./ui";

/* The tab's one relative-time clock. Client-only: ui.tsx is also imported by server pages, where these hooks don't exist. */

// One interval per tab. A per-list setState every 30s was re-rendering every notification and network row.
let clock = 0;
const clockListeners = new Set<() => void>();
let clockTimer = 0;

function emitClock() {
  clock += 1;
  clockListeners.forEach((l) => l());
}

function subscribeClock(onStoreChange: () => void) {
  clockListeners.add(onStoreChange);
  if (clockListeners.size === 1 && typeof window !== "undefined") clockTimer = window.setInterval(emitClock, 30_000);
  return () => {
    clockListeners.delete(onStoreChange);
    if (clockListeners.size === 0) {
      window.clearInterval(clockTimer);
      clockTimer = 0;
    }
  };
}

const clockSnapshot = () => clock;

/** The shared 30s tick. Snapshot stays 0 through hydration, then bumps so subscribers re-render. */
export function useAgoTick() {
  return useSyncExternalStore(subscribeClock, clockSnapshot, () => 0);
}

/** Same string as `ago`. Only this node re-renders on the shared clock, not the list that rendered it. */
export function Ago({ at }: { at: number }) {
  useAgoTick();
  return ago(at);
}

/** Epoch ms at the start of this hour, null on the server. The 30s clock notifies, but the value changes only hourly. */
export function useHourStart(): number | null {
  return useSyncExternalStore<number | null>(
    subscribeClock,
    () => Math.floor(Date.now() / 3_600_000) * 3_600_000,
    () => null,
  );
}
