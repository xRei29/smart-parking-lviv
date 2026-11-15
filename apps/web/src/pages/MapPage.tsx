import { Layers, Route, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { AddressSearch } from "../map/AddressSearch";
import { ColorModeToggle } from "../map/ColorModeToggle";
import { Legend } from "../map/Legend";
import { useMapState } from "../map/MapProvider";
import { MapView } from "../map/MapView";
import { SiteDetails } from "../map/SiteDetails";
import { PlannerPanel } from "../plan/PlannerPanel";

const CHIP =
  "flex min-h-12 items-center gap-2 rounded-full border border-line bg-surface/90 px-4 text-sm font-semibold text-ink shadow-panel backdrop-blur transition-colors hover:bg-surface";

/**
 * `/map`: a full-screen map. On top of it only small things: a search bar and two buttons.
 * The route planner opens in its own panel, the chosen site shows as a card at the bottom.
 */
export function MapPage() {
  const { t } = useTranslation();
  const isDesktop = useIsDesktop();
  const map = useMapState();
  const [routeOpen, setRouteOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const { status, selected, picking } = map;

  // While a stop is being picked on the map, the panel gets out of the way, then comes back.
  const wasPicking = useRef(false);
  useEffect(() => {
    if (picking) setRouteOpen(false);
    else if (wasPicking.current) setRouteOpen(true);
    wasPicking.current = picking;
  }, [picking]);

  // A new answer of the planner is worth showing right away.
  useEffect(() => {
    if (map.result) setRouteOpen(true);
  }, [map.result]);

  const openRoute = () => {
    setLayersOpen(false);
    map.select(null);
    setRouteOpen(true);
  };

  const state = status.error
    ? t("panel.error")
    : status.loading && status.count === 0
      ? t("panel.loading")
      : status.count === 0
        ? t("panel.empty")
        : null;

  return (
    <div className="absolute inset-0">
      <MapView
        controls={isDesktop ? "bottom-left" : "top-right"}
        colorMode={map.colorMode}
        selected={selected}
        onSelect={(site) => {
          map.select(site);
          if (site && !isDesktop) setRouteOpen(false);
        }}
        onStatus={map.setStatus}
        stops={map.stops}
        plan={map.plan}
        picking={map.picking}
        onPickPoint={map.pickPoint}
        onStopMove={map.relocateStopById}
        focus={map.focus}
        fit={map.fit}
      />

      {/* top bar: search and the two buttons */}
      <div
        data-testid="map-search"
        className="absolute inset-x-3 top-3 z-20 mx-auto flex max-w-2xl items-center gap-2"
      >
        <div className="min-w-0 flex-1">
          <AddressSearch
            variant="pill"
            onPick={(place) => {
              map.choosePlace(place);
              setRouteOpen(true);
            }}
          />
        </div>
        <button
          type="button"
          className={CHIP}
          aria-expanded={routeOpen}
          onClick={() => (routeOpen ? setRouteOpen(false) : openRoute())}
        >
          <Route aria-hidden="true" size={18} />
          <span className="hidden sm:inline">{t("map.route")}</span>
          <span className="sr-only sm:hidden">{t("map.route")}</span>
          {map.stops.length > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs font-bold text-accent-ink">
              {map.stops.length}
            </span>
          )}
        </button>
        <button
          type="button"
          className={CHIP}
          aria-expanded={layersOpen}
          onClick={() => setLayersOpen((value) => !value)}
        >
          <Layers aria-hidden="true" size={18} />
          <span className="hidden sm:inline">{t("map.layers")}</span>
          <span className="sr-only sm:hidden">{t("map.layers")}</span>
        </button>
      </div>

      {layersOpen && (
        <div className="absolute right-3 top-[4.75rem] z-20 w-72 rounded-card border border-line bg-surface/95 p-4 shadow-panel backdrop-blur">
          <ColorModeToggle value={map.colorMode} onChange={map.setColorMode} />
          <Legend colorMode={map.colorMode} />
        </div>
      )}

      {state && (
        <p
          role="status"
          className="absolute left-3 top-[4.75rem] z-10 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-sm text-ink-muted shadow-card backdrop-blur"
        >
          {state}
          {status.error && (
            <button type="button" className="ml-2 font-semibold text-accent" onClick={status.retry}>
              {t("panel.retry")}
            </button>
          )}
        </p>
      )}

      {picking && (
        <div
          role="status"
          className="absolute inset-x-3 bottom-6 z-20 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full border border-accent bg-surface px-5 py-2 shadow-panel"
        >
          <span className="text-sm font-semibold">{t("map.pickHint")}</span>
          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-muted"
            aria-label={t("map.cancelPick")}
            onClick={map.togglePicking}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
      )}

      {/* the route planner */}
      {routeOpen && (
        <section
          data-testid="route-panel"
          aria-label={t("map.route")}
          className={`absolute z-20 flex flex-col border border-line bg-surface shadow-panel ${
            isDesktop
              ? "bottom-3 left-3 top-[4.75rem] w-[380px] rounded-card"
              : "inset-x-0 bottom-0 top-[4.75rem] rounded-t-card"
          }`}
        >
          <div className="flex items-center justify-between px-5 pt-3">
            <p className="eyebrow">{t("map.route")}</p>
            <button
              type="button"
              onClick={() => setRouteOpen(false)}
              aria-label={t("map.closePanel")}
              className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted"
            >
              <X aria-hidden="true" size={20} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
            <PlannerPanel
              stops={map.stops}
              picking={map.picking}
              onPlace={map.choosePlace}
              onTogglePicking={map.togglePicking}
              onRemove={map.removeStopById}
              onMove={map.moveStopById}
              onDwell={map.stepStopDwell}
              result={map.result}
              onResult={map.onResult}
              selectedLabel={map.selectedLabel}
              onSelectLabel={map.selectLabel}
            />
          </div>
        </section>
      )}

      {/* the chosen site */}
      {selected && (
        <div
          data-testid="site-card"
          className={`absolute z-20 overflow-y-auto border border-line bg-surface p-4 shadow-panel ${
            isDesktop
              ? "right-4 top-[4.75rem] max-h-[calc(100%-6rem)] w-[24rem] rounded-card"
              : "inset-x-0 bottom-0 max-h-[62%] rounded-t-card pb-[max(1rem,env(safe-area-inset-bottom))]"
          }`}
        >
          <SiteDetails site={selected} onClose={() => map.select(null)} />
        </div>
      )}
    </div>
  );
}
