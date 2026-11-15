import type { ExpressionSpecification } from "maplibre-gl";
import type { ResolvedTheme } from "../theme/theme";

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
export const siteColor: ExpressionSpecification = ["coalesce", ["get", "color"], FREE_COLOR];

/** Green -> yellow -> red by the (simulated) occupancy; grey if there is none. */
export const occupancyColor: ExpressionSpecification = [
  "case",
  ["==", ["get", "occupancy"], null],
  NO_DATA_COLOR,
  ["interpolate", ["linear"], ["to-number", ["get", "occupancy"], 0], ...OCCUPANCY_STOPS.flat()],
];

/**
 * Colors of everything drawn on the map by the app, for each theme. The base map is light or dark
 * (public/map/style*.json); these keep our lines, labels and markers readable on top of it.
 * Zone colors come from the data and are the same in both themes.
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

export const MAP_COLORS: Record<ResolvedTheme, MapColors> = {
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

export const mapColors = (theme: ResolvedTheme): MapColors => MAP_COLORS[theme];

const darkSiteColor: ExpressionSpecification = ["coalesce", ["get", "color"], MAP_COLORS.dark.free];

const darkOccupancyColor: ExpressionSpecification = [
  "case",
  ["==", ["get", "occupancy"], null],
  MAP_COLORS.dark.noData,
  ["interpolate", ["linear"], ["to-number", ["get", "occupancy"], 0], ...OCCUPANCY_STOPS.flat()],
];

/** The same expressions every time, so the map does not repaint without a reason. */
export const colorExpression = (
  mode: ColorMode,
  theme: ResolvedTheme = "light",
): ExpressionSpecification => {
  if (theme === "dark") return mode === "occupancy" ? darkOccupancyColor : darkSiteColor;
  return mode === "occupancy" ? occupancyColor : siteColor;
};

/** Official lots (paid, solid) and the OSM supplement (free, dashed) are drawn separately. */
export const isOfficial: ExpressionSpecification = ["==", ["get", "source"], "real"];
export const isOsm: ExpressionSpecification = ["==", ["get", "source"], "osm"];

export const isPoint: ExpressionSpecification = ["==", ["geometry-type"], "Point"];
export const isLine: ExpressionSpecification = ["==", ["geometry-type"], "LineString"];
export const isPolygon: ExpressionSpecification = ["==", ["geometry-type"], "Polygon"];
export const isLineOrPolygon: ExpressionSpecification = ["any", isLine, isPolygon];

/** Matches only the selected site (id -1 matches nothing). */
export const isSelected = (id: number | null): ExpressionSpecification => [
  "==",
  ["get", "id"],
  id ?? -1,
];

/** Percent label ("72%") shown on sites in the occupancy mode. */
export const occupancyLabel: ExpressionSpecification = [
  "concat",
  ["to-string", ["round", ["*", ["to-number", ["get", "occupancy"], 0], 100]]],
  "%",
];
export const hasOccupancy: ExpressionSpecification = ["!=", ["get", "occupancy"], null];

/** Line width grows with zoom so streets stay readable from city to street level. */
export const lineWidth = (scale: number): ExpressionSpecification => [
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

/** Layers that can be clicked: the wide invisible "hit" layer makes thin lines easy to tap. */
export const CLICKABLE_LAYERS = [
  "sites-hit",
  "sites-fill",
  "sites-points",
  "clusters",
  "cluster-single",
];
