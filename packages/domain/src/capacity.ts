import {
  DEFAULT_PARKING_GEOMETRY,
  slotLengthM,
  type ParkingGeometryConfig,
} from "./parkingConfig.js";

/**
 * Number of cars that fit in a zone: floor(L_eff / (L_car + S)).
 * `effectiveLengthM` is the zone length minus the excluded stretches
 * (crossings, junctions, driveways).
 */
export function computeCapacity(
  effectiveLengthM: number,
  config: ParkingGeometryConfig = DEFAULT_PARKING_GEOMETRY,
): number {
  if (!Number.isFinite(effectiveLengthM) || effectiveLengthM <= 0) return 0;
  return Math.floor(effectiveLengthM / slotLengthM(config));
}

/**
 * How many parking candidate points one continuous stretch of a zone gets.
 * Points are placed about `candidateStepM` apart; a stretch shorter than one
 * parking slot gets none.
 */
export function candidateCount(
  componentLengthM: number,
  config: ParkingGeometryConfig = DEFAULT_PARKING_GEOMETRY,
): number {
  if (componentLengthM < slotLengthM(config)) return 0;
  return Math.max(1, Math.round(componentLengthM / config.candidateStepM));
}

/**
 * Share of the zone capacity represented by one candidate point:
 * the real spacing between points divided by the slot length (50 m / 5.5 m by default).
 */
export function capacityShare(
  stepM: number,
  config: ParkingGeometryConfig = DEFAULT_PARKING_GEOMETRY,
): number {
  return stepM / slotLengthM(config);
}
