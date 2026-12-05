// The limits, the quick choices and "until the end of the day" are shared with the site.
export {
  MAX_MIN,
  MIN_MIN,
  QUICK_HOURS,
  STEP_MIN,
  clampDuration,
  untilEndOfDay,
} from "@smart-parking/shared";

/** "01:59:56" for the time left; never negative. */
export function formatCountdown(msLeft: number): string {
  const total = Math.max(0, Math.floor(msLeft / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** Share of the bought time already used, 0..1 (for the thin progress bar). */
export function usedShare(startedAt: number, paidUntil: number, now: number): number {
  const span = paidUntil - startedAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - startedAt) / span));
}
