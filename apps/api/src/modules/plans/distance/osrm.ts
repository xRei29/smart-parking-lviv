import type { DistanceProvider, LatLng, RouteLine } from "@smart-parking/domain";
import { encodePolyline } from "./polyline.js";

export interface OsrmOptions {
  /** Base URLs of the two OSRM servers, e.g. http://localhost:5001 (foot) and :5002 (car). */
  footUrl: string;
  carUrl: string;
  /** How long to wait for one answer, ms. */
  timeoutMs?: number;
  /** After a failure OSRM is not tried again for this long, ms (avoids a timeout on every request). */
  cooldownMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

interface TableResponse {
  code: string;
  durations?: (number | null)[][];
}
interface RouteResponse {
  code: string;
  routes?: { geometry?: RouteLine }[];
}

/**
 * Real walking and driving times from the OSRM routing servers.
 * Throws on any failure: wrap it in FallbackDistanceProvider so the app keeps working.
 */
export class OsrmProvider implements DistanceProvider {
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private unavailableUntil = 0;

  constructor(private readonly options: OsrmOptions) {
    this.timeoutMs = options.timeoutMs ?? 1500;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  /** GET a JSON answer; remembers a failure so the next calls fail fast during the cooldown. */
  private async getJson<T>(url: string): Promise<T> {
    if (this.now() < this.unavailableUntil)
      throw new Error("OSRM is temporarily marked unavailable");
    try {
      const response = await this.fetchImpl(url, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!response.ok) throw new Error(`OSRM responded with HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      this.unavailableUntil = this.now() + this.cooldownMs;
      throw error;
    }
  }

  /** Time matrix in minutes between `from` and `to`; unreachable pairs are Infinity. */
  private async table(
    baseUrl: string,
    profile: string,
    from: LatLng[],
    to: LatLng[],
  ): Promise<number[][]> {
    if (from.length === 0 || to.length === 0) return from.map(() => []);
    const coordinates = encodeURIComponent(`polyline(${encodePolyline([...from, ...to])})`);
    const sources = from.map((_, i) => i).join(";");
    const destinations = to.map((_, i) => from.length + i).join(";");
    const url = `${baseUrl}/table/v1/${profile}/${coordinates}?sources=${sources}&destinations=${destinations}&annotations=duration`;

    const body = await this.getJson<TableResponse>(url);
    if (body.code !== "Ok" || !body.durations) throw new Error(`OSRM table failed: ${body.code}`);
    return body.durations.map((row) =>
      row.map((seconds) => (seconds === null ? Infinity : seconds / 60)),
    );
  }

  walkMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]> {
    return this.table(this.options.footUrl, "foot", from, to);
  }

  driveMatrix(from: LatLng[], to: LatLng[]): Promise<number[][]> {
    return this.table(this.options.carUrl, "driving", from, to);
  }

  async walkRoute(path: LatLng[]): Promise<RouteLine> {
    const coordinates = encodeURIComponent(`polyline(${encodePolyline(path)})`);
    const url = `${this.options.footUrl}/route/v1/foot/${coordinates}?overview=full&geometries=geojson`;
    const body = await this.getJson<RouteResponse>(url);
    const geometry = body.routes?.[0]?.geometry;
    if (body.code !== "Ok" || !geometry) throw new Error(`OSRM route failed: ${body.code}`);
    return geometry;
  }
}
