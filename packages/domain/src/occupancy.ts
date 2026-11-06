// DEMO occupancy model. The city does not publish live occupancy, so profiles are simulated:
// a daytime peak that depends on the tariff zone, lower on weekends and holidays,
// plus a small seeded noise. The same inputs always give the same numbers.
export type DayType = "weekday" | "saturday" | "sunday_holiday";
export const DAY_TYPES: readonly DayType[] = ["weekday", "saturday", "sunday_holiday"];

/** Daytime peak occupancy (0..1) per tariff zone; `null` = free parking outside the zones. */
const ZONE_PEAK: Record<string, number> = {
  I: 0.9,
  II: 0.85,
  III: 0.7,
  IV: 0.55,
  V: 0.9,
  T: 0.6,
};
const FREE_PARKING_PEAK = 0.5;

/** Hourly shape of a weekday: 0 = empty street, 1 = peak. */
const WEEKDAY_SHAPE = [
  0.12, 0.1, 0.08, 0.08, 0.1, 0.15, 0.3, 0.55, 0.8, 0.95, 1, 1, 1, 1, 1, 0.98, 0.95, 0.9, 0.8, 0.65,
  0.5, 0.35, 0.25, 0.18,
];
/** Weekends peak later and lower. */
const SATURDAY_SHAPE = [
  0.12, 0.1, 0.08, 0.08, 0.08, 0.1, 0.15, 0.25, 0.4, 0.6, 0.8, 0.95, 1, 1, 0.98, 0.95, 0.9, 0.85,
  0.75, 0.6, 0.45, 0.35, 0.25, 0.18,
];
const DAY_TYPE_FACTOR: Record<DayType, number> = {
  weekday: 1,
  saturday: 0.8,
  sunday_holiday: 0.55,
};

/** FNV-1a hash of a string, used to derive independent seeds. */
function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** mulberry32: small seeded PRNG returning numbers in [0, 1). */
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Daytime peak for a zone code (I..V, T) or null for free parking. */
export function zonePeak(zone: string | null): number {
  if (zone === null) return FREE_PARKING_PEAK;
  return ZONE_PEAK[zone] ?? FREE_PARKING_PEAK;
}

/**
 * Occupancy 0..1 for each hour 0..23 of one day type.
 * `siteKey` (e.g. the site code) makes every site slightly different but reproducible.
 */
export function occupancyForDay(siteKey: string, zone: string | null, dayType: DayType): number[] {
  const peak = zonePeak(zone);
  const shape = dayType === "weekday" ? WEEKDAY_SHAPE : SATURDAY_SHAPE;
  const siteOffset = (makeRng(hashString(`${siteKey}:offset`))() - 0.5) * 0.16; // +-0.08
  const noise = makeRng(hashString(`${siteKey}:${dayType}`));

  return shape.map((level) => {
    const base = peak * DAY_TYPE_FACTOR[dayType] * level;
    const value = base + siteOffset * level + (noise() - 0.5) * 0.1; // noise +-0.05
    return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
  });
}

/** All three day types for a site. */
export function occupancyProfile(siteKey: string, zone: string | null): Record<DayType, number[]> {
  return {
    weekday: occupancyForDay(siteKey, zone, "weekday"),
    saturday: occupancyForDay(siteKey, zone, "saturday"),
    sunday_holiday: occupancyForDay(siteKey, zone, "sunday_holiday"),
  };
}
