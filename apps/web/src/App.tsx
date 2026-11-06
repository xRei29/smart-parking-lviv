import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Place, SiteFeature } from "./api";
import { AddressSearch } from "./map/AddressSearch";
import { ColorModeToggle } from "./map/ColorModeToggle";
import { destinationFromPlace, type Destination } from "./map/destination";
import { DestinationPanel } from "./map/DestinationPanel";
import type { ColorMode } from "./map/layers";
import { Legend } from "./map/Legend";
import { MapView, type FocusRequest, type MapStatus } from "./map/MapView";
import { SiteDetails } from "./map/SiteDetails";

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
  const [status, setStatus] = useState<MapStatus>(INITIAL_STATUS);
  const [colorMode, setColorMode] = useState<ColorMode>("zone");
  const [selected, setSelected] = useState<SiteFeature | null>(null);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [picking, setPicking] = useState(false);
  const [focus, setFocus] = useState<FocusRequest | null>(null);

  // Escape closes the site details and cancels picking the destination.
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

  const chooseOnMap = useCallback((next: Destination) => {
    setDestination(next);
    setPicking(false);
  }, []);

  const choosePlace = useCallback((place: Place) => {
    setDestination(destinationFromPlace(place));
    setPicking(false);
    setFocus((previous) => ({
      lng: place.lng,
      lat: place.lat,
      zoom: PLACE_ZOOM,
      seq: (previous?.seq ?? 0) + 1,
    }));
  }, []);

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
        destination={destination}
        picking={picking}
        onDestination={chooseOnMap}
        focus={focus}
      />

      <aside
        aria-label={t("appTitle")}
        className="absolute inset-x-0 bottom-0 max-h-[46dvh] overflow-y-auto rounded-t-card border-t border-line bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:left-0 md:right-auto md:max-h-none md:w-80 md:rounded-none md:border-r md:border-t-0"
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

        <AddressSearch onPick={choosePlace} />
        <DestinationPanel
          destination={destination}
          picking={picking}
          onTogglePicking={() => setPicking((value) => !value)}
          onReset={() => setDestination(null)}
        />

        <div className="my-3 border-t border-line" />

        {selected ? (
          <SiteDetails site={selected} onClose={() => setSelected(null)} />
        ) : (
          <p className="mb-3 text-sm text-ink-muted">{t("site.hint")}</p>
        )}

        <ColorModeToggle value={colorMode} onChange={setColorMode} />
        <Legend colorMode={colorMode} />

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
