// The route planner as pure functions, for the site and the Android app: the stops (the app state
// just holds the array), the walk limit, the arrival time, and the map data of a chosen plan.
import type { FeatureCollection, LineString } from "geojson";
import type { MapTheme } from "./mapStyle";
import { ApiRequestError, type Plan, type PlanStopBody } from "./types";

export const MAX_STOPS = 5;
export const DEFAULT_DWELL_MIN = 60;
export const MIN_DWELL_MIN = 5;
export const MAX_DWELL_MIN = 720;
export const DWELL_STEP_MIN = 15;

export interface PlannerStop {
  id: number;
  label: string;
  lat: number;
  lng: number;
  dwellMin: number;
}

export interface NewStop {
  label: string;
  lat: number;
  lng: number;
}

/** A stop dropped on the map: coordinates rounded to ~10 cm, the label is made by the caller. */
export function pointStop(lat: number, lng: number, label: string): NewStop {
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), label };
}

/** Appends a stop; when five stops exist the list is returned unchanged. */
export function addStop(stops: PlannerStop[], place: NewStop, id: number): PlannerStop[] {
  if (stops.length >= MAX_STOPS) return stops;
  return [...stops, { ...place, id, dwellMin: DEFAULT_DWELL_MIN }];
}

export const removeStop = (stops: PlannerStop[], id: number): PlannerStop[] =>
  stops.filter((s) => s.id !== id);

/** Moves a stop one place up (-1) or down (+1): the order is the order of visiting. */
export function moveStop(stops: PlannerStop[], id: number, delta: -1 | 1): PlannerStop[] {
  const from = stops.findIndex((s) => s.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= stops.length) return stops;
  const next = [...stops];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** Next value of the dwell time on a 15-minute grid, within 5..720 minutes. */
export function stepDwellValue(current: number, direction: 1 | -1): number {
  if (direction > 0)
    return Math.min(MAX_DWELL_MIN, (Math.floor(current / DWELL_STEP_MIN) + 1) * DWELL_STEP_MIN);
  return Math.max(MIN_DWELL_MIN, (Math.ceil(current / DWELL_STEP_MIN) - 1) * DWELL_STEP_MIN);
}

export function stepDwell(stops: PlannerStop[], id: number, direction: 1 | -1): PlannerStop[] {
  return stops.map((s) =>
    s.id === id ? { ...s, dwellMin: stepDwellValue(s.dwellMin, direction) } : s,
  );
}

/** A pin was moved: the stop keeps its place in the list but gets the new point. */
export function replaceStopPlace(stops: PlannerStop[], id: number, place: NewStop): PlannerStop[] {
  return stops.map((s) => (s.id === id ? { ...s, ...place } : s));
}

export const toRequestStops = (stops: PlannerStop[]): PlanStopBody[] =>
  stops.map(({ label, lat, lng, dwellMin }) => ({ label, lat, lng, dwellMin }));

/** "2026-11-09T10:05" (value of <input type="datetime-local">, local time) -> ISO with an offset. */
export function arrivalToIso(localValue: string): string | null {
  const date = new Date(localValue);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Current local time rounded up to 5 minutes, in the format of <input type="datetime-local">. */
export function defaultArrivalValue(now: Date = new Date()): string {
  const rounded = roundUpToStep(now, 5);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${rounded.getFullYear()}-${pad(rounded.getMonth() + 1)}-${pad(rounded.getDate())}T${pad(rounded.getHours())}:${pad(rounded.getMinutes())}`;
}

/** The time rounded up to a step of minutes (10:02 -> 10:05 for 5). */
export function roundUpToStep(time: Date, stepMin: number): Date {
  const step = stepMin * 60_000;
  return new Date(Math.ceil(time.getTime() / step) * step);
}

// "Ready to walk": the longest single walk the driver accepts (parking -> stop, stop -> stop).
// If every walk fits, the planner offers ONE parking; a second one appears only when it does not.

export const DEFAULT_WALK_LIMIT_MIN = 15;
export const MIN_WALK_LIMIT_MIN = 5;
export const MAX_WALK_LIMIT_MIN = 20;

/** Keeps a slider value inside the allowed range and on whole minutes. */
export function clampWalkLimit(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_WALK_LIMIT_MIN;
  return Math.min(MAX_WALK_LIMIT_MIN, Math.max(MIN_WALK_LIMIT_MIN, Math.round(minutes)));
}

/** About how far that is on foot (80 m a minute), for the hint under the slider. */
export function walkLimitMeters(minutes: number): number {
  return Math.round((minutes * 80) / 50) * 50;
}

/** "My minute" (UAH per minute): the range and the presets of the optimizer. */
export const MIN_VALUE_PER_MIN = 0.5;
export const MAX_VALUE_PER_MIN = 5;
export const VALUE_PER_MIN_PRESETS = [
  { value: 0.5, key: "presetEconomy" },
  { value: 1.5, key: "presetBalanced" },
  { value: 4, key: "presetBusy" },
] as const;

// Map data for a chosen plan: route lines, and the area to show.

/** One color per parking of a plan (stable order); enough for five groups. */
const GROUP_COLORS: Record<MapTheme, string[]> = {
  light: ["#2563eb", "#7c3aed", "#0d9488", "#c2410c", "#be185d"],
  // brighter, so that the lines stand out on a dark map
  dark: ["#60a5fa", "#a78bfa", "#2dd4bf", "#fb923c", "#f472b6"],
};

export const groupColor = (index: number, theme: MapTheme = "light"): string => {
  const colors = GROUP_COLORS[theme];
  return colors[index % colors.length]!;
};

/** Walking routes of every group as colored lines. Groups without geometry are skipped. */
export function routeCollection(
  plan: Plan | null,
  theme: MapTheme = "light",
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

/** Average simulated occupancy over the groups of a plan, in whole percent. */
export function averageOccupancyPercent(plan: Plan): number {
  if (plan.groups.length === 0) return 0;
  const sum = plan.groups.reduce((acc, g) => acc + g.occupancy, 0);
  return Math.round((sum / plan.groups.length) * 100);
}

/** i18n key of the message when the planner could not answer. */
export function planErrorKey(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 0) return "plan.error.network";
    if (error.status === 429) return "plan.error.rateLimit";
    if (error.code === "outside_service_area") return "plan.error.outside";
  }
  return "plan.error.generic";
}
