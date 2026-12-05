import { useQuery } from "@tanstack/react-query";
import type { SiteFeature, SiteProperties } from "@smart-parking/shared";
import { publicApi } from "./api";

/**
 * The properties of the selected site, fresh: the map list can be a minute old, but the panel must
 * show the occupancy and the number of cars now (they change when somebody pays or leaves).
 */
export function useSiteProperties(selected: SiteFeature | null): SiteProperties | null {
  const id = selected?.properties.id;
  const fresh = useQuery({
    queryKey: ["site", id],
    queryFn: () => publicApi.fetchSite(id!),
    enabled: id !== undefined,
    staleTime: 0,
    refetchInterval: 20_000,
  });
  return fresh.data?.properties ?? selected?.properties ?? null;
}
