import {
  DEFAULT_PARKING_GEOMETRY,
  slotLengthM,
  type ParkingGeometryConfig,
} from "./parkingConfig.js";

/** A site never has fewer places than this (project rule for OSM sites). */
export const MIN_SITE_CAPACITY = 2;
/** Area taken by one car in a parking lot, including driveways, m². */
export const AREA_PER_CAR_M2 = 25;
/** Share of places for people with disabilities when OSM has no tag (modelled). */
export const DISABLED_SHARE = 0.12;

/** Street parking: floor(L_eff / 5.5) per side that has parking, at least 2. */
export function streetCapacity(
  effectiveLengthM: number,
  sides: number,
  config: ParkingGeometryConfig = DEFAULT_PARKING_GEOMETRY,
): number {
  const perSide = Math.max(0, Math.floor(effectiveLengthM / slotLengthM(config)));
  return Math.max(MIN_SITE_CAPACITY, perSide * Math.max(1, sides));
}

/** Parking lot mapped as a polygon: area / 25, at least 2. */
export function areaCapacity(areaM2: number): number {
  return Math.max(MIN_SITE_CAPACITY, Math.floor(areaM2 / AREA_PER_CAR_M2));
}

export interface ResolvedCapacity {
  capacity: number;
  /** "tagged" if OSM has the number, "estimated" if we computed it. */
  quality: "tagged" | "estimated";
}

/** A tagged capacity wins over the estimate. */
export function resolveCapacity(tagged: number | null, estimate: number): ResolvedCapacity {
  if (tagged !== null && tagged > 0) return { capacity: tagged, quality: "tagged" };
  return { capacity: estimate, quality: "estimated" };
}

export interface ResolvedDisabled {
  capacityDisabled: number;
  /** "osm" if tagged, "modelled" if computed as round(capacity * 12%). */
  source: "osm" | "modelled";
}

export function resolveDisabledCapacity(capacity: number, tagged: number | null): ResolvedDisabled {
  if (tagged !== null) return { capacityDisabled: Math.min(tagged, capacity), source: "osm" };
  return { capacityDisabled: Math.round(capacity * DISABLED_SHARE), source: "modelled" };
}
