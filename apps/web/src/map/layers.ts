import type { ExpressionSpecification } from "maplibre-gl";

/** How sites are colored on the map. */
export type ColorMode = "zone" | "occupancy";

/** Color of parking outside the tariff zones (free parking from OpenStreetMap). */
export const FREE_COLOR = "#6b7280";
/** Highlight of the selected site. */
export const SELECTED_COLOR = "#2563eb";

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

export const colorExpression = (mode: ColorMode): ExpressionSpecification =>
  mode === "occupancy" ? occupancyColor : siteColor;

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
