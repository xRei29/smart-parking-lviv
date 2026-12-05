import type { ApiClient } from "./client";
import {
  ApiRequestError,
  type GeocodeResponse,
  type HealthResponse,
  type PlanRequestBody,
  type PlanResponse,
  type SiteFeature,
  type SitesResponse,
  type Zone,
} from "./types";

/** The calls that need no sign-in: the map, addresses, the planner. */
export function createPublicApi(client: ApiClient) {
  return {
    /** Calls the API health endpoint. A 503 answer still carries a valid body. */
    async fetchHealth(): Promise<HealthResponse> {
      try {
        return await client.json<HealthResponse>("/health");
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 503 && error.body) {
          return error.body as HealthResponse;
        }
        throw error;
      }
    },

    /** Sites inside a bounding box "minLon,minLat,maxLon,maxLat". */
    fetchSites: (bbox: string): Promise<SitesResponse> =>
      client.json<SitesResponse>(`/sites?bbox=${bbox}&limit=5000`),

    /** One site with its current occupancy and the number of cars parked through the service. */
    fetchSite: (id: number): Promise<SiteFeature> => client.json<SiteFeature>(`/sites/${id}`),

    async fetchZones(): Promise<Zone[]> {
      return (await client.json<{ zones: Zone[] }>("/zones")).zones;
    },

    fetchGeocode: (query: string): Promise<GeocodeResponse> =>
      client.json<GeocodeResponse>(`/geocode?q=${encodeURIComponent(query)}`),

    postPlan: (body: PlanRequestBody): Promise<PlanResponse> =>
      client.post<PlanResponse>("/plans", body),
  };
}
