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
