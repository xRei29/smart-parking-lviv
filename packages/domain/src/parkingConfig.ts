/**
 * Geometry constants for street parking ("blue lines" without marked spaces).
 * Values are configurable defaults, not city regulations.
 */
export interface ParkingGeometryConfig {
  /** Length of a typical car, meters. */
  carLengthM: number;
  /** Gap left between parked cars, meters. */
  gapM: number;
  /** Distance between generated parking candidate points along a zone, meters. */
  candidateStepM: number;
}

export const DEFAULT_PARKING_GEOMETRY: ParkingGeometryConfig = {
  carLengthM: 4.5,
  gapM: 1.0,
  candidateStepM: 50,
};

/** Street length taken by one parked car (car + gap), meters: 5.5 by default. */
export function slotLengthM(config: ParkingGeometryConfig = DEFAULT_PARKING_GEOMETRY): number {
  return config.carLengthM + config.gapM;
}
