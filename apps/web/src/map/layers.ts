import type { ExpressionSpecification } from "maplibre-gl";

/** Color of parking outside the tariff zones (free parking from OpenStreetMap). */
export const FREE_COLOR = "#6b7280";

/** Zone color from the data; free parking has none and falls back to grey. */
export const siteColor: ExpressionSpecification = ["coalesce", ["get", "color"], FREE_COLOR];

/** Official lots (paid, solid) and the OSM supplement (free, dashed) are drawn separately. */
export const isOfficial: ExpressionSpecification = ["==", ["get", "source"], "real"];
export const isOsm: ExpressionSpecification = ["==", ["get", "source"], "osm"];

export const isPoint: ExpressionSpecification = ["==", ["geometry-type"], "Point"];
export const isLine: ExpressionSpecification = ["==", ["geometry-type"], "LineString"];
export const isPolygon: ExpressionSpecification = ["==", ["geometry-type"], "Polygon"];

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
