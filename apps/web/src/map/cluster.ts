// Clustering of parking sites at low zoom. Sites are lines and polygons, but MapLibre clusters
// only points, so every site gets one representative point and goes to a separate cluster source.
import type { Feature, FeatureCollection, Geometry, Point, Position } from "geojson";
import type { ExpressionSpecification } from "maplibre-gl";
import type { SiteFeature, SiteProperties } from "../api";
import { FREE_COLOR, NO_DATA_COLOR, OCCUPANCY_STOPS } from "./layers";

/** From this zoom on sites are drawn as lines; below it as clusters. */
export const CLUSTER_ZOOM = 14;

/** One point that stands for a whole site: a point itself, or the middle of a line/polygon. */
export function representativePoint(geometry: Geometry): Position {
  const middleOf = (coordinates: Position[]): Position =>
    coordinates[Math.floor(coordinates.length / 2)]!;
  const average = (coordinates: Position[]): Position => {
    const sum = coordinates.reduce<[number, number]>(
      (a, c) => [a[0] + c[0]!, a[1] + c[1]!],
      [0, 0],
    );
    return [sum[0] / coordinates.length, sum[1] / coordinates.length];
  };

  switch (geometry.type) {
    case "Point":
      return geometry.coordinates;
    case "LineString":
      return middleOf(geometry.coordinates);
    case "MultiLineString": {
      // The longest part (by vertex count) is the main street part of the site.
      const main = [...geometry.coordinates].sort((a, b) => b.length - a.length)[0] ?? [];
      return middleOf(main);
    }
    case "Polygon":
      return average(geometry.coordinates[0] ?? []);
    case "MultiPolygon":
      return average(geometry.coordinates[0]?.[0] ?? []);
    default:
      return [0, 0];
  }
}

export type ClusterPointProps = SiteProperties & { zoneKey: string };

/** The key of a site for counting: its zone code, or "free" outside the tariff zones. */
export const zoneKeyOf = (zone: string | null): string => zone ?? "free";

export function toPointCollection(
  features: SiteFeature[],
): FeatureCollection<Point, ClusterPointProps> {
  return {
    type: "FeatureCollection",
    features: features.map((f): Feature<Point, ClusterPointProps> => ({
      type: "Feature",
      id: f.id,
      geometry: { type: "Point", coordinates: representativePoint(f.geometry) },
      properties: { ...f.properties, zoneKey: zoneKeyOf(f.properties.zone) },
    })),
  };
}

/** Counters MapLibre keeps for every cluster: sites per zone and the sum of occupancy. */
export function clusterProperties(zoneCodes: string[]): Record<string, ExpressionSpecification> {
  const props: Record<string, ExpressionSpecification> = {
    occ_sum: ["+", ["to-number", ["get", "occupancy"], 0]] as unknown as ExpressionSpecification,
  };
  for (const code of [...zoneCodes, "free"]) {
    props[`n_${code}`] = [
      "+",
      ["case", ["==", ["get", "zoneKey"], code], 1, 0],
    ] as unknown as ExpressionSpecification;
  }
  return props;
}

/** Ring color of a cluster in the zone mode: the color of the zone with the most sites inside. */
export function dominantZoneColor(
  zones: { code: string; color: string }[],
  freeColor: string = FREE_COLOR,
): ExpressionSpecification {
  const entries = [...zones.map((z) => [z.code, z.color] as const), ["free", freeColor] as const];
  const branches = entries.flatMap(([code, color]) => {
    const others = entries.filter(([other]) => other !== code);
    const wins = [
      "all",
      ...others.map(([other]) => [">=", ["get", `n_${code}`], ["get", `n_${other}`]]),
    ];
    return [wins, color];
  });
  return ["case", ...branches, freeColor] as unknown as ExpressionSpecification;
}

/** Ring color of a cluster in the occupancy mode: the average occupancy of its sites. */
export const averageOccupancyColorFor = (noDataColor: string): ExpressionSpecification =>
  [
    "case",
    ["==", ["get", "point_count"], 0],
    noDataColor,
    [
      "interpolate",
      ["linear"],
      ["/", ["get", "occ_sum"], ["get", "point_count"]],
      ...OCCUPANCY_STOPS.flat(),
    ],
  ] as unknown as ExpressionSpecification;

export const averageOccupancyColor: ExpressionSpecification =
  averageOccupancyColorFor(NO_DATA_COLOR);
