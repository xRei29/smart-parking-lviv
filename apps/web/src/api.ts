import type { Feature, FeatureCollection, Geometry } from "geojson";

export interface HealthResponse {
  status: "ok" | "degraded";
  db: "up" | "down";
}

/** Properties of one parking site as returned by GET /sites. */
export interface SiteProperties {
  id: number;
  code: string;
  source: "real" | "osm";
  name: string;
  address: string | null;
  kind: string;
  /** Tariff zone code (I..V, T) or null for free parking. */
  zone: string | null;
  zoneName: string | null;
  /** Zone color from the city map; null for free parking. */
  color: string | null;
  rateUahPerHour: number | null;
  scheduleText: string | null;
  paidNow: boolean;
  capacity: number;
  capacityDisabled: number;
  sourceDisabled: "official" | "osm" | "modelled";
  quality: "official" | "tagged" | "estimated";
  evPlaces: number;
  /** 0..1, simulated (demo) */
  occupancy: number | null;
}

export type SiteFeature = Feature<Geometry, SiteProperties>;

export interface SitesResponse extends FeatureCollection<Geometry, SiteProperties> {
  meta: {
    count: number;
    total: number;
    truncated: boolean;
    dayType: string;
    hour: number;
    occupancyIsDemo: boolean;
  };
}

export interface Zone {
  code: string;
  name: string;
  shortName: string;
  color: string;
  rateUahPerHour: number;
  sites: number;
  capacity: number;
}

async function getJson<T>(url: string, acceptedStatuses: number[] = []): Promise<T> {
  const response = await fetch(url);
  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    throw new Error(`API responded with status ${response.status} for ${url}`);
  }
  return (await response.json()) as T;
}

/** Calls the API health endpoint. A 503 response still carries a valid body. */
export const fetchHealth = (): Promise<HealthResponse> =>
  getJson<HealthResponse>("/api/health", [503]);

/** Sites inside a bounding box "minLon,minLat,maxLon,maxLat". */
export const fetchSites = (bbox: string): Promise<SitesResponse> =>
  getJson<SitesResponse>(`/api/sites?bbox=${bbox}&limit=5000`);

export const fetchZones = async (): Promise<Zone[]> =>
  (await getJson<{ zones: Zone[] }>("/api/zones")).zones;

/** A place found by the address search. */
export interface Place {
  label: string;
  lat: number;
  lng: number;
  kind: "street" | "house" | "locality" | "other";
}

export interface GeocodeResponse {
  results: Place[];
  /** The search provider is down: the user can still drop a pin on the map. */
  degraded: boolean;
}

export const fetchGeocode = (query: string): Promise<GeocodeResponse> =>
  getJson<GeocodeResponse>(`/api/geocode?q=${encodeURIComponent(query)}`);

/** One stop of the planner request. */
export interface PlanStopBody {
  label: string;
  lat: number;
  lng: number;
  dwellMin: number;
}

export interface PlanRequestBody {
  stops: PlanStopBody[];
  /** ISO time with an offset. */
  arrivalAt: string;
  preferences: { valuePerMin: number; maxWalkMin: number };
}

export interface PlanGroup {
  /** Indices of the stops served from this parking. */
  stopIdx: number[];
  parking: {
    siteId: number;
    name: string;
    address: string | null;
    zone: string | null;
    zoneName: string | null;
    lat: number;
    lng: number;
    rateUahPerHour: number | null;
  };
  feeUah: number;
  walkMin: number;
  maxWalkMin: number;
  /** 0..1, simulated (demo) */
  occupancy: number;
  stayMin: number;
  costUah: number;
  walkGeometry: { type: "LineString"; coordinates: [number, number][] } | null;
  driveFromPreviousMin: number | null;
  why: string[];
}

export type PlanLabel = "economy" | "balanced" | "closest";

export interface Plan {
  label: PlanLabel;
  totalCostUah: number;
  feeUah: number;
  walkMinTotal: number;
  driveMinTotal: number;
  groups: PlanGroup[];
}

export interface PlanResponse {
  plans: Plan[];
  meta: {
    candidates: number;
    computedMs: number;
    degraded: boolean;
    /** The longest single walk the plans respect, minutes. */
    walkLimitMin: number;
    reason?: "no_candidates" | "no_feasible_parking";
  };
}

/** An error answer of our API ({ code, message, details }) or a network failure (status 0). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The parsed JSON body of the error answer, if there was one. */
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

export async function postPlan(body: PlanRequestBody): Promise<PlanResponse> {
  let response: Response;
  try {
    response = await fetch("/api/plans", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiRequestError(0, "network", "network error");
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
    } | null;
    throw new ApiRequestError(
      response.status,
      error?.code ?? "unknown",
      error?.message ?? `HTTP ${response.status}`,
    );
  }
  return (await response.json()) as PlanResponse;
}
