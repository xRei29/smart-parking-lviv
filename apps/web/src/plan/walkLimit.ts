// "Ready to walk": the longest single walk the driver accepts (parking -> stop, stop -> stop).
// If every walk fits, the planner offers ONE parking; a second one appears only when it does not.

export const DEFAULT_WALK_LIMIT_MIN = 15;
export const MIN_WALK_LIMIT_MIN = 5;
export const MAX_WALK_LIMIT_MIN = 20;

/** Keeps a slider value inside the allowed range and on whole minutes. */
export function clampWalkLimit(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_WALK_LIMIT_MIN;
  return Math.min(MAX_WALK_LIMIT_MIN, Math.max(MIN_WALK_LIMIT_MIN, Math.round(minutes)));
}

/** About how far that is on foot (80 m a minute), for the hint under the slider. */
export function walkLimitMeters(minutes: number): number {
  return Math.round((minutes * 80) / 50) * 50;
}
