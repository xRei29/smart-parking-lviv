import { useEffect, useState } from "react";
import type { SiteFeature } from "./api";
import { uk } from "./i18n/uk";
import { ColorModeToggle } from "./map/ColorModeToggle";
import type { ColorMode } from "./map/layers";
import { Legend } from "./map/Legend";
import { MapView, type MapStatus } from "./map/MapView";
import { SiteDetails } from "./map/SiteDetails";

const INITIAL_STATUS: MapStatus = {
  loading: true,
  error: false,
  count: 0,
  truncated: false,
  retry: () => {},
};

/**
 * Full-screen map. The panel is on the left on desktop and a bottom sheet on phones
 * (390 px and up), with room for the device safe area.
 */
export function App() {
  const [status, setStatus] = useState<MapStatus>(INITIAL_STATUS);
  const [colorMode, setColorMode] = useState<ColorMode>("zone");
  const [selected, setSelected] = useState<SiteFeature | null>(null);

  // Escape closes the details of the selected site.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  let state: string;
  if (status.error) state = uk.panel.error;
  else if (status.loading && status.count === 0) state = uk.panel.loading;
  else if (status.count === 0) state = uk.panel.empty;
  else state = uk.panel.visible(status.count);

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <MapView
        colorMode={colorMode}
        selected={selected}
        onSelect={setSelected}
        onStatus={setStatus}
      />

      <aside
        aria-label={uk.appTitle}
        className="absolute inset-x-0 bottom-0 max-h-[46dvh] overflow-y-auto rounded-t-card border-t border-line bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:left-0 md:right-auto md:max-h-none md:w-80 md:rounded-none md:border-r md:border-t-0"
      >
        <h1 className="mb-1 text-lg font-bold">{uk.appTitle}</h1>
        <p role="status" aria-live="polite" className="mb-3 text-sm text-ink-muted">
          {state}
        </p>
        {status.error && (
          <button
            type="button"
            onClick={status.retry}
            className="mb-3 rounded-card border border-line px-4 font-medium"
          >
            {uk.panel.retry}
          </button>
        )}
        {status.truncated && <p className="mb-3 text-sm">{uk.panel.truncated}</p>}

        {selected ? (
          <SiteDetails site={selected} onClose={() => setSelected(null)} />
        ) : (
          <p className="mb-3 text-sm text-ink-muted">{uk.site.hint}</p>
        )}

        <ColorModeToggle value={colorMode} onChange={setColorMode} />
        <Legend colorMode={colorMode} />

        <p className="mt-3 rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
          {uk.legend.demoOccupancy}
        </p>
        <p className="mt-3 text-xs text-ink-muted">
          {uk.attribution.osm}
          <br />
          {uk.attribution.lots}
        </p>
      </aside>
    </div>
  );
}
