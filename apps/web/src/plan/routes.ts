// Map data for a chosen plan: route lines, and the area to show.
import type { FeatureCollection, LineString } from "geojson";
import type { Plan } from "../api";
import type { ResolvedTheme } from "../theme/theme";

/** One color per parking of a plan (stable order); enough for five groups. */
const GROUP_COLORS: Record<ResolvedTheme, string[]> = {
  light: ["#2563eb", "#7c3aed", "#0d9488", "#c2410c", "#be185d"],
  // brighter, so that the lines stand out on a dark map
  dark: ["#60a5fa", "#a78bfa", "#2dd4bf", "#fb923c", "#f472b6"],
};

export const groupColor = (index: number, theme: ResolvedTheme = "light"): string => {
  const colors = GROUP_COLORS[theme];
  return colors[index % colors.length]!;
};

/** Walking routes of every group as colored lines. Groups without geometry are skipped. */
export function routeCollection(
  plan: Plan | null,
  theme: ResolvedTheme = "light",
): FeatureCollection<LineString> {
  const features = (plan?.groups ?? []).flatMap((group, index) =>
    group.walkGeometry
      ? [
          {
            type: "Feature" as const,
            properties: { color: groupColor(index, theme), group: index },
            geometry: group.walkGeometry,
          },
        ]
      : [],
  );
  return { type: "FeatureCollection", features };
}

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Smallest box around the stops and the parkings of a plan; null when there is nothing. */
export function planBounds(
  stops: { lat: number; lng: number }[],
  plan: Plan | null,
): Bounds | null {
  const points = [
    ...stops,
    ...(plan?.groups.map((g) => ({ lat: g.parking.lat, lng: g.parking.lng })) ?? []),
  ];
  if (points.length === 0) return null;
  return {
    west: Math.min(...points.map((p) => p.lng)),
    south: Math.min(...points.map((p) => p.lat)),
    east: Math.max(...points.map((p) => p.lng)),
    north: Math.max(...points.map((p) => p.lat)),
  };
}
