// How long a driver can buy at once, the quick choices and "until the end of the day". The limits
// are the server's (apps/api/src/modules/orders/service.ts); the site and the app use the same ones.

/** The shortest and the longest time that can be bought at once, and the step. */
export const MIN_MIN = 30;
export const MAX_MIN = 12 * 60;
export const STEP_MIN = 30;
/** Quick choices in hours; "until the end of the day" is added next to them. */
export const QUICK_HOURS = [1, 2, 4, 6, 8] as const;

/** Keeps the chosen time inside the allowed range (and inside a shorter site limit, if any). */
export function clampDuration(minutes: number, longest: number = MAX_MIN): number {
  return Math.min(Math.min(longest, MAX_MIN), Math.max(MIN_MIN, minutes));
}

/**
 * Minutes from `now` until 23:59 local time, rounded up to the step and kept inside the limits: at
 * 14:00 it is 10 hours, late in the evening 30 minutes. At night and in the morning the day is
 * longer than the limit: then `whole` is false and the button says "the longest" instead of "until
 * the end of the day", so it does not promise more than is bought.
 */
export function untilEndOfDay(
  now: Date,
  longest: number = MAX_MIN,
): { minutes: number; whole: boolean } {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
  const left = Math.ceil(Math.ceil((end.getTime() - now.getTime()) / 60_000) / STEP_MIN) * STEP_MIN;
  const minutes = clampDuration(left, longest);
  return { minutes, whole: minutes >= left };
}
