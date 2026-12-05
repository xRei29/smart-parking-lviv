// State of the planner's stops as pure functions: shared with the Android app. Only the label of a
// point dropped on the map is made here, in the language of the page.
import { pointStop, replaceStopPlace, type NewStop, type PlannerStop } from "@smart-parking/shared";
import { t } from "../i18n";

export {
  DEFAULT_DWELL_MIN,
  DWELL_STEP_MIN,
  MAX_DWELL_MIN,
  MAX_STOPS,
  MIN_DWELL_MIN,
  addStop,
  arrivalToIso,
  defaultArrivalValue,
  moveStop,
  removeStop,
  stepDwell,
  stepDwellValue,
  toRequestStops,
  type NewStop,
  type PlannerStop,
} from "@smart-parking/shared";

/** Label for a stop dropped on the map: there is no address, so it shows coordinates. */
export function mapPointLabel(lat: number, lng: number): string {
  // not `lat`/`lng` as names: `lng` is the language option of i18next and would pick the language
  return t("planner.mapPoint", { latitude: lat.toFixed(5), longitude: lng.toFixed(5) });
}

export function stopFromPoint(lat: number, lng: number): NewStop {
  return pointStop(lat, lng, mapPointLabel(lat, lng));
}

/** A pin was dragged: the stop keeps its place in the list but gets the new point. */
export function relocateStop(
  stops: PlannerStop[],
  id: number,
  lat: number,
  lng: number,
): PlannerStop[] {
  return replaceStopPlace(stops, id, stopFromPoint(lat, lng));
}
