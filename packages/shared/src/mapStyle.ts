// How parking sites are drawn on the map, for the site and the Android app: colors, MapLibre
// expressions and the clusters of low zoom. The expressions are plain arrays here (this package
// does not depend on a map library); each app gives them the type of its own map library.
import type { Feature, FeatureCollection, Geometry, Point, Position } from "geojson";
import type { SiteFeature, SiteProperties } from "./types";

/** A MapLibre style expression (a JSON array). */
export type MapExpression = unknown[];

export type MapTheme = "light" | "dark";

/** How sites are colored on the map. */
export type ColorMode = "zone" | "occupancy";

/** Color of parking outside the tariff zones (free parking from OpenStreetMap). */
export const FREE_COLOR = "#6b7280";
/** Highlight of the selected site. */
export const SELECTED_COLOR = "#8f5f0a";

/** Occupancy scale: green (empty) -> yellow -> red (full). Also used by the legend gradient. */
export const OCCUPANCY_STOPS: [number, string][] = [
  [0, "#22c55e"],
  [0.5, "#eab308"],
  [1, "#dc2626"],
];
export const NO_DATA_COLOR = "#9ca3af";

/** Zone color from the data; free parking has none and falls back to grey. */
export const siteColor: MapExpression = ["coalesce", ["get", "color"], FREE_COLOR];

/** Green -> yellow -> red by the (simulated) occupancy; grey if there is none. */
export const occupancyColor: MapExpression = [
  "case",
  ["==", ["get", "occupancy"], null],
  NO_DATA_COLOR,
  ["interpolate", ["linear"], ["to-number", ["get", "occupancy"], 0], ...OCCUPANCY_STOPS.flat()],
];

/**
 * Colors of everything drawn on the map by the app, for each theme. The base map is light or dark;
 * these keep our lines, labels and markers readable on top of it. Zone colors come from the data
 * and are the same in both themes.
 */
export interface MapColors {
  /** Free parking (OpenStreetMap) and the fallback color of a site. */
  free: string;
  noData: string;
  /** The highlight of the selected site and of its ring. */
  selected: string;
  /** A halo under lines and markers that separates them from the map (the color of the map). */
  casing: string;
  /** Text on the map (percent labels, cluster numbers) and its halo. */
  labelText: string;
  labelHalo: string;
  /** Fill of a cluster circle. */
  clusterFill: string;
  /** The edge of small markers. */
  markerStroke: string;
  /** The pin of a stop, and the number inside it. */
  stopPin: string;
  stopPinText: string;
  /** The text "P" on the colored parking marker. */
  parkingMarkerText: string;
}

export const MAP_COLORS: Record<MapTheme, MapColors> = {
  light: {
    free: FREE_COLOR,
    noData: NO_DATA_COLOR,
    selected: "#8f5f0a",
    casing: "#ffffff",
    labelText: "#111827",
    labelHalo: "#ffffff",
    clusterFill: "#ffffff",
    markerStroke: "#ffffff",
    stopPin: "#dc2626",
    stopPinText: "#ffffff",
    parkingMarkerText: "#ffffff",
  },
  dark: {
    free: "#94a3b8",
    noData: "#64748b",
    selected: "#e3b05b",
    casing: "#0d0e11",
    labelText: "#f3efe7",
    labelHalo: "#0d0e11",
    clusterFill: "#15171b",
    markerStroke: "#0d0e11",
    stopPin: "#f87171",
    stopPinText: "#450a0a",
    parkingMarkerText: "#0d0e11",
  },
};

export const mapColors = (theme: MapTheme): MapColors => MAP_COLORS[theme];

const darkSiteColor: MapExpression = ["coalesce", ["get", "color"], MAP_COLORS.dark.free];

const darkOccupancyColor: MapExpression = [
  "case",
  ["==", ["get", "occupancy"], null],
  MAP_COLORS.dark.noData,
  ["interpolate", ["linear"], ["to-number", ["get", "occupancy"], 0], ...OCCUPANCY_STOPS.flat()],
];

/** The same expressions every time, so the map does not repaint without a reason. */
export const colorExpression = (mode: ColorMode, theme: MapTheme = "light"): MapExpression => {
  if (theme === "dark") return mode === "occupancy" ? darkOccupancyColor : darkSiteColor;
  return mode === "occupancy" ? occupancyColor : siteColor;
};

/** Official lots (paid, solid) and the OSM supplement (free, dashed) are drawn separately. */
export const isOfficial: MapExpression = ["==", ["get", "source"], "real"];
export const isOsm: MapExpression = ["==", ["get", "source"], "osm"];

export const isPoint: MapExpression = ["==", ["geometry-type"], "Point"];
export const isLine: MapExpression = ["==", ["geometry-type"], "LineString"];
export const isPolygon: MapExpression = ["==", ["geometry-type"], "Polygon"];
export const isLineOrPolygon: MapExpression = ["any", isLine, isPolygon];

/** Matches only the selected site (id -1 matches nothing). */
export const isSelected = (id: number | null): MapExpression => ["==", ["get", "id"], id ?? -1];

/** Percent label ("72%") shown on sites in the occupancy mode. */
export const occupancyLabel: MapExpression = [
  "concat",
  ["to-string", ["round", ["*", ["to-number", ["get", "occupancy"], 0], 100]]],
  "%",
];
export const hasOccupancy: MapExpression = ["!=", ["get", "occupancy"], null];

/** Line width grows with zoom so streets stay readable from city to street level. */
export const lineWidth = (scale: number): MapExpression => [
  "interpolate",
  ["linear"],
  ["zoom"],
  11,
  1.2 * scale,
  14,
  3 * scale,
  17,
  7 * scale,
];

// Clustering of parking sites at low zoom. Sites are lines and polygons, but MapLibre clusters
// only points, so every site gets one representative point and goes to a separate cluster source.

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
export function clusterProperties(zoneCodes: string[]): Record<string, MapExpression> {
  const props: Record<string, MapExpression> = {
    occ_sum: ["+", ["to-number", ["get", "occupancy"], 0]],
  };
  for (const code of [...zoneCodes, "free"]) {
    props[`n_${code}`] = ["+", ["case", ["==", ["get", "zoneKey"], code], 1, 0]];
  }
  return props;
}

/** Ring color of a cluster in the zone mode: the color of the zone with the most sites inside. */
export function dominantZoneColor(
  zones: { code: string; color: string }[],
  freeColor: string = FREE_COLOR,
): MapExpression {
  const entries = [...zones.map((z) => [z.code, z.color] as const), ["free", freeColor] as const];
  const branches = entries.flatMap(([code, color]) => {
    const others = entries.filter(([other]) => other !== code);
    const wins = [
      "all",
      ...others.map(([other]) => [">=", ["get", `n_${code}`], ["get", `n_${other}`]]),
    ];
    return [wins, color];
  });
  return ["case", ...branches, freeColor];
}

/** Ring color of a cluster in the occupancy mode: the average occupancy of its sites. */
export const averageOccupancyColorFor = (noDataColor: string): MapExpression => [
  "case",
  ["==", ["get", "point_count"], 0],
  noDataColor,
  [
    "interpolate",
    ["linear"],
    ["/", ["get", "occ_sum"], ["get", "point_count"]],
    ...OCCUPANCY_STOPS.flat(),
  ],
];

export const averageOccupancyColor: MapExpression = averageOccupancyColorFor(NO_DATA_COLOR);
