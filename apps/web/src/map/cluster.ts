// Clustering of parking sites at low zoom: the code lives in the shared package (the Android app
// clusters the same way); here the expressions get the types of maplibre-gl.
import type { ExpressionSpecification } from "maplibre-gl";
import * as shared from "@smart-parking/shared";

export {
  CLUSTER_ZOOM,
  representativePoint,
  toPointCollection,
  zoneKeyOf,
  type ClusterPointProps,
} from "@smart-parking/shared";

export const clusterProperties = (zoneCodes: string[]) =>
  shared.clusterProperties(zoneCodes) as Record<string, ExpressionSpecification>;

export const dominantZoneColor = (zones: { code: string; color: string }[], freeColor?: string) =>
  shared.dominantZoneColor(zones, freeColor) as ExpressionSpecification;

export const averageOccupancyColorFor = (noDataColor: string) =>
  shared.averageOccupancyColorFor(noDataColor) as ExpressionSpecification;

export const averageOccupancyColor = shared.averageOccupancyColor as ExpressionSpecification;
