/** The shortest and the longest time that can be bought at once, and the step (as on the server). */
export const MIN_MIN = 30;
export const MAX_MIN = 12 * 60;
export const STEP_MIN = 30;
export const QUICK_HOURS = [1, 2, 3, 4];

/** Keeps the chosen time inside the allowed range. */
export function clampDuration(minutes: number, longest: number = MAX_MIN): number {
  return Math.min(Math.min(longest, MAX_MIN), Math.max(MIN_MIN, minutes));
}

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
