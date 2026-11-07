// State of the planner's stops as pure functions (the React state just holds the array).
import { t } from "../i18n";
import type { PlanStopBody } from "../api";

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

/** Label for a stop dropped on the map: there is no address, so it shows coordinates. */
export function mapPointLabel(lat: number, lng: number): string {
  return t("planner.mapPoint", { lat: lat.toFixed(5), lng: lng.toFixed(5) });
}

export function stopFromPoint(lat: number, lng: number): NewStop {
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    label: mapPointLabel(lat, lng),
  };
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

/** A pin was dragged: the stop keeps its place in the list but gets the new point. */
export function relocateStop(
  stops: PlannerStop[],
  id: number,
  lat: number,
  lng: number,
): PlannerStop[] {
  return stops.map((s) => (s.id === id ? { ...s, ...stopFromPoint(lat, lng) } : s));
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
  const step = 5 * 60_000;
  const rounded = new Date(Math.ceil(now.getTime() / step) * step);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${rounded.getFullYear()}-${pad(rounded.getMonth() + 1)}-${pad(rounded.getDate())}T${pad(rounded.getHours())}:${pad(rounded.getMinutes())}`;
}
