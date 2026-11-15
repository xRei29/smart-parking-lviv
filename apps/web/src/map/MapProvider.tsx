import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Place, Plan, PlanLabel, PlanResponse, SiteFeature } from "../api";
import { planBounds } from "../plan/routes";
import {
  addStop,
  moveStop,
  relocateStop,
  removeStop,
  stepDwell,
  stopFromPoint,
  type NewStop,
  type PlannerStop,
} from "../plan/stops";
import type { ColorMode } from "./layers";
import type { FitRequest, FocusRequest, MapStatus } from "./MapView";

const INITIAL_STATUS: MapStatus = {
  loading: true,
  error: false,
  count: 0,
  truncated: false,
  retry: () => {},
};

/** Zoom used when the map flies to a searched address: close enough to see the site lines. */
const PLACE_ZOOM = 16;

/** Everything the map pages share: the selected site, the stops of the planner and its answer. */
export interface MapState {
  status: MapStatus;
  setStatus: (status: MapStatus) => void;
  colorMode: ColorMode;
  setColorMode: (mode: ColorMode) => void;
  selected: SiteFeature | null;
  select: (site: SiteFeature | null) => void;
  stops: PlannerStop[];
  picking: boolean;
  togglePicking: () => void;
  focus: FocusRequest | null;
  fit: FitRequest | null;
  result: PlanResponse | null;
  onResult: (result: PlanResponse | null) => void;
  selectedLabel: PlanLabel | null;
  selectLabel: (label: PlanLabel | null) => void;
  plan: Plan | null;
  choosePlace: (place: Place) => void;
  pickPoint: (lat: number, lng: number) => void;
  removeStopById: (id: number) => void;
  moveStopById: (id: number, delta: -1 | 1) => void;
  stepStopDwell: (id: number, direction: -1 | 1) => void;
  relocateStopById: (id: number, lat: number, lng: number) => void;
}

const MapContext = createContext<MapState | null>(null);

export function MapProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<MapStatus>(INITIAL_STATUS);
  const [colorMode, setColorMode] = useState<ColorMode>("zone");
  const [selected, setSelected] = useState<SiteFeature | null>(null);
  const [stops, setStops] = useState<PlannerStop[]>([]);
  const [picking, setPicking] = useState(false);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [fit, setFit] = useState<FitRequest | null>(null);
  const [result, setResult] = useState<PlanResponse | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<PlanLabel | null>(null);
  const nextId = useRef(1);

  // Escape closes the site details and cancels picking a stop on the map.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelected(null);
        setPicking(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Any change of the stops makes an old answer wrong, so it is dropped.
  const changeStops = useCallback((change: (current: PlannerStop[]) => PlannerStop[]) => {
    setStops(change);
    setResult(null);
    setSelectedLabel(null);
  }, []);

  const add = useCallback(
    (place: NewStop) => changeStops((current) => addStop(current, place, nextId.current++)),
    [changeStops],
  );

  const pickPoint = useCallback(
    (lat: number, lng: number) => {
      add(stopFromPoint(lat, lng));
      setPicking(false);
    },
    [add],
  );

  const choosePlace = useCallback(
    (place: Place) => {
      add({ label: place.label, lat: place.lat, lng: place.lng });
      setPicking(false);
      setFocus((previous) => ({
        lng: place.lng,
        lat: place.lat,
        zoom: PLACE_ZOOM,
        seq: (previous?.seq ?? 0) + 1,
      }));
    },
    [add],
  );

  const onResult = useCallback((next: PlanResponse | null) => {
    setResult(next);
    // Show the "balanced" plan first; if it is absent, the first one.
    const first = next?.plans.find((p) => p.label === "balanced") ?? next?.plans[0] ?? null;
    setSelectedLabel(first?.label ?? null);
  }, []);

  const plan = useMemo(
    () => result?.plans.find((p) => p.label === selectedLabel) ?? null,
    [result, selectedLabel],
  );

  // When a plan is shown, move the map so that the stops and the parkings are visible.
  useEffect(() => {
    if (!plan) return;
    const bounds = planBounds(stops, plan);
    if (bounds) setFit((previous) => ({ bounds, seq: (previous?.seq ?? 0) + 1 }));
    // The stops cannot change while this plan is shown, so `plan` is the only trigger.
  }, [plan]);

  const value = useMemo<MapState>(
    () => ({
      status,
      setStatus,
      colorMode,
      setColorMode,
      selected,
      select: setSelected,
      stops,
      picking,
      togglePicking: () => setPicking((value) => !value),
      focus,
      fit,
      result,
      onResult,
      selectedLabel,
      selectLabel: setSelectedLabel,
      plan,
      choosePlace,
      pickPoint,
      removeStopById: (id) => changeStops((current) => removeStop(current, id)),
      moveStopById: (id, delta) => changeStops((current) => moveStop(current, id, delta)),
      stepStopDwell: (id, direction) => changeStops((current) => stepDwell(current, id, direction)),
      relocateStopById: (id, lat, lng) =>
        changeStops((current) => relocateStop(current, id, lat, lng)),
    }),
    [
      status,
      colorMode,
      selected,
      stops,
      picking,
      focus,
      fit,
      result,
      onResult,
      selectedLabel,
      plan,
      choosePlace,
      pickPoint,
      changeStops,
    ],
  );

  return <MapContext.Provider value={value}>{children}</MapContext.Provider>;
}

export function useMapState(): MapState {
  const value = useContext(MapContext);
  if (!value) throw new Error("useMapState must be used inside <MapProvider>");
  return value;
}
