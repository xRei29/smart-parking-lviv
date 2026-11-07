import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Place, PlanLabel, PlanResponse, SiteFeature } from "./api";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { FinesPage } from "./account/FinesPage";
import { LoginPage } from "./account/LoginPage";
import { PanelNav } from "./account/PanelNav";
import { PaymentsPage } from "./account/PaymentsPage";
import { SessionPage } from "./account/SessionPage";
import { VehiclesPage } from "./account/VehiclesPage";
import { useIsDesktop } from "./hooks/useIsDesktop";
import { ColorModeToggle } from "./map/ColorModeToggle";
import type { ColorMode } from "./map/layers";
import { Legend } from "./map/Legend";
import { MapView, type FitRequest, type FocusRequest, type MapStatus } from "./map/MapView";
import { SiteDetails } from "./map/SiteDetails";
import { AdminPage } from "./staff/AdminPage";
import { InspectorPage } from "./staff/InspectorPage";
import { PlannerPanel } from "./plan/PlannerPanel";
import { planBounds } from "./plan/routes";
import {
  addStop,
  moveStop,
  relocateStop,
  removeStop,
  stepDwell,
  stopFromPoint,
  type NewStop,
  type PlannerStop,
} from "./plan/stops";

const INITIAL_STATUS: MapStatus = {
  loading: true,
  error: false,
  count: 0,
  truncated: false,
  retry: () => {},
};

/** Zoom used when the map flies to a searched address: close enough to see the site lines. */
const PLACE_ZOOM = 16;

/**
 * Full-screen map. The panel is on the left on desktop and a bottom sheet on phones
 * (390 px and up), with room for the device safe area.
 */
export function App() {
  const { t } = useTranslation();
  const isDesktop = useIsDesktop();
  const path = useLocation().pathname;
  const onPlanner = path === "/";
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

  let state: string;
  if (status.error) state = t("panel.error");
  else if (status.loading && status.count === 0) state = t("panel.loading");
  else if (status.count === 0) state = t("panel.empty");
  else state = t("panel.visible", { n: status.count });

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <MapView
        colorMode={colorMode}
        selected={selected}
        onSelect={setSelected}
        onStatus={setStatus}
        stops={stops}
        plan={plan}
        picking={picking}
        onPickPoint={pickPoint}
        onStopMove={(id, lat, lng) => changeStops((current) => relocateStop(current, id, lat, lng))}
        focus={focus}
        fit={fit}
      />

      <aside
        aria-label={t("appTitle")}
        className="absolute inset-x-0 bottom-0 max-h-[50dvh] overflow-y-auto rounded-t-card border-t border-line bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:left-0 md:right-auto md:max-h-none md:w-96 md:rounded-none md:border-r md:border-t-0"
      >
        <h1 className="mb-1 text-lg font-bold">{t("appTitle")}</h1>
        <p role="status" aria-live="polite" className="mb-3 text-sm text-ink-muted">
          {state}
        </p>
        {status.error && (
          <button
            type="button"
            onClick={status.retry}
            className="mb-3 rounded-card border border-line px-4 font-medium"
          >
            {t("panel.retry")}
          </button>
        )}
        {status.truncated && <p className="mb-3 text-sm">{t("panel.truncated")}</p>}

        <PanelNav />

        {/* The site picked on the map is shown with the planner; other sections stay uncluttered. */}
        {onPlanner && selected && <SiteDetails site={selected} onClose={() => setSelected(null)} />}

        <Routes>
          <Route
            index
            element={
              <>
                <PlannerPanel
                  stops={stops}
                  picking={picking}
                  onPlace={choosePlace}
                  onTogglePicking={() => setPicking((value) => !value)}
                  onRemove={(id) => changeStops((current) => removeStop(current, id))}
                  onMove={(id, delta) => changeStops((current) => moveStop(current, id, delta))}
                  onDwell={(id, direction) =>
                    changeStops((current) => stepDwell(current, id, direction))
                  }
                  result={result}
                  onResult={onResult}
                  selectedLabel={selectedLabel}
                  onSelectLabel={setSelectedLabel}
                />
                {!selected && <p className="my-3 text-sm text-ink-muted">{t("site.hint")}</p>}
              </>
            }
          />
          <Route path="session" element={<SessionPage />} />
          <Route path="vehicles" element={<VehiclesPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="fines" element={<FinesPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="inspector" element={<InspectorPage site={selected} />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        <details open={isDesktop} className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
            {t("panel.mapSettings")}
          </summary>
          <ColorModeToggle value={colorMode} onChange={setColorMode} />
          <Legend colorMode={colorMode} />
        </details>

        <p className="mt-3 rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
          {t("legend.demoOccupancy")}
        </p>
        <p className="mt-3 text-xs text-ink-muted">
          {t("attribution.osm")}
          <br />
          {t("attribution.lots")}
        </p>
      </aside>
    </div>
  );
}
