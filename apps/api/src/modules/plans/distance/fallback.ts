import type { DistanceProvider, LatLng, RouteLine } from "@smart-parking/domain";

/**
 * Uses the primary provider (OSRM); if it fails, silently switches to the fallback (Haversine)
 * and remembers that, so the response can say `meta.degraded = true`.
 * Create one instance per request: `degraded` describes that request only.
 */
export class FallbackDistanceProvider implements DistanceProvider {
  degraded = false;

  constructor(
    private readonly primary: DistanceProvider,
    private readonly fallback: DistanceProvider,
  ) {}

  private async attempt<T>(use: (provider: DistanceProvider) => Promise<T>): Promise<T> {
    try {
      return await use(this.primary);
    } catch {
      this.degraded = true;
      return use(this.fallback);
    }
  }

  walkMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]> {
    return this.attempt((p) => p.walkMatrix(from, to));
  }

  driveMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]> {
    return this.attempt((p) => p.driveMatrix(from, to));
  }

  walkRoute(path: LatLng[]): Promise<RouteLine> {
    return this.attempt((p) => p.walkRoute(path));
  }
}
