// The colors and expressions of the map live in the shared package (the Android app draws the same
// map); here they get the types of maplibre-gl.
import type { ExpressionSpecification } from "maplibre-gl";
import * as shared from "@smart-parking/shared";
import type { ResolvedTheme } from "../theme/theme";

export {
  FREE_COLOR,
  MAP_COLORS,
  NO_DATA_COLOR,
  OCCUPANCY_STOPS,
  SELECTED_COLOR,
  mapColors,
  type ColorMode,
  type MapColors,
} from "@smart-parking/shared";

const typed = (expression: shared.MapExpression) => expression as ExpressionSpecification;

export const siteColor = typed(shared.siteColor);
export const occupancyColor = typed(shared.occupancyColor);

/** The same expressions every time, so the map does not repaint without a reason. */
export const colorExpression = (
  mode: shared.ColorMode,
  theme: ResolvedTheme = "light",
): ExpressionSpecification => typed(shared.colorExpression(mode, theme));

export const isOfficial = typed(shared.isOfficial);
export const isOsm = typed(shared.isOsm);
export const isPoint = typed(shared.isPoint);
export const isLine = typed(shared.isLine);
export const isPolygon = typed(shared.isPolygon);
export const isLineOrPolygon = typed(shared.isLineOrPolygon);
export const isSelected = (id: number | null) => typed(shared.isSelected(id));
export const occupancyLabel = typed(shared.occupancyLabel);
export const hasOccupancy = typed(shared.hasOccupancy);
export const lineWidth = (scale: number) => typed(shared.lineWidth(scale));

/** Layers that can be clicked: the wide invisible "hit" layer makes thin lines easy to tap. */
export const CLICKABLE_LAYERS = [
  "sites-hit",
  "sites-fill",
  "sites-points",
  "clusters",
  "cluster-single",
];
