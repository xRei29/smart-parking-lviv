// Distances and walking/driving times between points. The optimizer only knows this interface:
// the real routing service (OSRM) and the offline fallback are plugged in from outside.

export interface LatLng {
  lat: number;
  lng: number;
}

/** A GeoJSON line (kept here so the domain package needs no GeoJSON typings). */
export interface RouteLine {
  type: "LineString";
  /** [longitude, latitude] pairs. */
  coordinates: [number, number][];
}

export interface DistanceProvider {
  /** Walking time in minutes: result[i][j] is from `from[i]` to `to[j]`. Unreachable = Infinity. */
  walkMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]>;
  /** Driving time in minutes, same shape as `walkMatrix`. */
  driveMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]>;
  /** The walking route through all `path` points, in order. */
  walkRoute(path: LatLng[]): Promise<RouteLine>;
}

const EARTH_RADIUS_M = 6_371_000;

/** Straight-line distance in meters between two points (haversine formula). */
export function haversineM(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export interface HaversineOptions {
  /** Real streets are longer than the straight line: the distance is multiplied by this. */
  detourFactor: number;
  /** Walking speed, meters per minute (80 m/min = 4.8 km/h). */
  walkMetersPerMin: number;
  /** Average city driving speed, meters per minute (500 m/min = 30 km/h). */
  driveMetersPerMin: number;
}

export const DEFAULT_HAVERSINE_OPTIONS: HaversineOptions = {
  detourFactor: 1.3,
  walkMetersPerMin: 80,
  driveMetersPerMin: 500,
};

/**
 * Offline fallback: times from the straight-line distance (x 1.3, 80 m/min on foot).
 * Less accurate than OSRM but never fails, so the planner keeps working when OSRM is down.
 */
export class HaversineProvider implements DistanceProvider {
  private readonly options: HaversineOptions;

  constructor(options: Partial<HaversineOptions> = {}) {
    this.options = { ...DEFAULT_HAVERSINE_OPTIONS, ...options };
  }

  private matrix(from: LatLng[], to: LatLng[], metersPerMin: number): number[][] {
    return from.map((a) =>
      to.map((b) => (haversineM(a, b) * this.options.detourFactor) / metersPerMin),
    );
  }

  async walkMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]> {
    return this.matrix(from, to, this.options.walkMetersPerMin);
  }

  async driveMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]> {
    return this.matrix(from, to, this.options.driveMetersPerMin);
  }

  /** Without a street network the best "route" is the straight line through the points. */
  async walkRoute(path: LatLng[]): Promise<RouteLine> {
    return { type: "LineString", coordinates: path.map((p) => [p.lng, p.lat]) };
  }
}
