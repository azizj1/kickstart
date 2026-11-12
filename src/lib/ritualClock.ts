/** Active ritual time so far. `lastTickAt` is null while the clock is paused. */
export interface RitualClock {
  activeMs: number;
  lastTickAt: number | null;
}

export const RITUAL_BUDGET_MS = 5 * 60_000;
export const RITUAL_TICK_MS = 1000;
/** A tick this long after the previous one means the laptop slept or the page was frozen. */
export const RITUAL_MAX_GAP_MS = 5000;
/** Unsaved active time that triggers a save while the clock runs. */
export const RITUAL_FLUSH_MS = 20_000;

export const pausedClock = (activeMs = 0): RitualClock => ({ activeMs, lastTickAt: null });

/** Count the time since the previous tick. The first tick after a pause, and a tick after a long gap, count nothing. */
export function tick(clock: RitualClock, now: number): RitualClock {
  const gap = clock.lastTickAt === null ? 0 : now - clock.lastTickAt;
  const counted = gap > 0 && gap <= RITUAL_MAX_GAP_MS ? gap : 0;
  return { activeMs: clock.activeMs + counted, lastTickAt: now };
}

/** Count the time up to `now`, then stop counting until the next tick. */
export function pause(clock: RitualClock, now: number): RitualClock {
  return pausedClock(tick(clock, now).activeMs);
}

/** "45s" under a minute, "5m 30s" from a minute up. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
