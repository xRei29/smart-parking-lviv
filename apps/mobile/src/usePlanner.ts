import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_WALK_LIMIT_MIN,
  addStop,
  moveStop,
  planBounds,
  pointStop,
  removeStop,
  roundUpToStep,
  stepDwell,
  toRequestStops,
  type NewStop,
  type Place,
  type PlanLabel,
  type PlanResponse,
  type PlannerStop,
} from "@smart-parking/shared";
import { publicApi } from "./api";
import i18n from "./i18n";
import type { FitRequest } from "./SitesMap";

/** The planner's settings that are not stops: when, "my minute", how far to walk. */
export interface PlannerSettings {
  arrival: Date;
  valuePerMin: number;
  walkLimit: number;
}

/** Label of a stop dropped on the map: there is no address, so it shows coordinates. */
function mapPointLabel(lat: number, lng: number): string {
  // not `lat`/`lng` as names: `lng` is the language option of i18next
  return i18n.t("planner.mapPoint", { latitude: lat.toFixed(5), longitude: lng.toFixed(5) });
}

/**
 * The state of the route planner, as on the site (MapProvider): the stops, the answer of the
 * server, the chosen card and the box the map must show. It lives in the map tab, so it stays
 * while the panel is hidden (a stop is being picked on the map).
 */
export function usePlanner() {
  const [stops, setStops] = useState<PlannerStop[]>([]);
  const [picking, setPicking] = useState(false);
  const [result, setResult] = useState<PlanResponse | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<PlanLabel | null>(null);
  const [fit, setFit] = useState<FitRequest | null>(null);
  const [settings, setSettings] = useState<PlannerSettings>(() => ({
    arrival: roundUpToStep(new Date(), 5),
    valuePerMin: 1.5,
    walkLimit: DEFAULT_WALK_LIMIT_MIN,
  }));
  const nextId = useRef(1);

  // Another stop or setting makes the old answer wrong: it goes away.
  const clearResult = useCallback(() => {
    setResult(null);
    setSelectedLabel(null);
  }, []);

  const changeStops = useCallback(
    (change: (current: PlannerStop[]) => PlannerStop[]) => {
      setStops(change);
      clearResult();
    },
    [clearResult],
  );

  const add = useCallback(
    (place: NewStop) => changeStops((current) => addStop(current, place, nextId.current++)),
    [changeStops],
  );

  const mutation = useMutation({
    mutationFn: publicApi.postPlan,
    onSuccess: (next: PlanResponse) => {
      setResult(next);
      const first = next.plans.find((p) => p.label === "balanced") ?? next.plans[0] ?? null;
      setSelectedLabel(first?.label ?? null);
    },
  });

  const plan = useMemo(
    () => result?.plans.find((p) => p.label === selectedLabel) ?? null,
    [result, selectedLabel],
  );

  // A chosen card shows its stops and parkings on the map.
  useEffect(() => {
    if (!plan) return;
    const bounds = planBounds(stops, plan);
    if (bounds) setFit((previous) => ({ bounds, seq: (previous?.seq ?? 0) + 1 }));
    // only a new card moves the map
  }, [plan]);

  const find = () => {
    if (stops.length === 0) return;
    clearResult();
    // a time that has passed while the panel was open means "now"
    const now = new Date();
    const arrival = settings.arrival < now ? now : settings.arrival;
    mutation.mutate({
      stops: toRequestStops(stops),
      arrivalAt: arrival.toISOString(),
      preferences: { valuePerMin: settings.valuePerMin, maxWalkMin: settings.walkLimit },
    });
  };

  return {
    stops,
    picking,
    togglePicking: () => setPicking((value) => !value),
    stopPicking: () => setPicking(false),
    choosePlace: (place: Place) => {
      add({ label: place.label, lat: place.lat, lng: place.lng });
      setPicking(false);
    },
    pickPoint: (lat: number, lng: number) => {
      add(pointStop(lat, lng, mapPointLabel(lat, lng)));
      setPicking(false);
    },
    /** A stop at a known point with its own name ("My location"). */
    addPoint: (lat: number, lng: number, label: string) => {
      add(pointStop(lat, lng, label));
      setPicking(false);
    },
    remove: (id: number) => changeStops((current) => removeStop(current, id)),
    move: (id: number, delta: -1 | 1) => changeStops((current) => moveStop(current, id, delta)),
    dwell: (id: number, direction: -1 | 1) =>
      changeStops((current) => stepDwell(current, id, direction)),
    settings,
    changeSettings: (change: Partial<PlannerSettings>) => {
      setSettings((current) => ({ ...current, ...change }));
      clearResult();
    },
    find,
    finding: mutation.isPending,
    error: mutation.isError ? mutation.error : null,
    result,
    selectedLabel,
    selectLabel: setSelectedLabel,
    plan,
    fit,
  };
}

export type Planner = ReturnType<typeof usePlanner>;
