import { useQuery } from "@tanstack/react-query";
import { fetchZones } from "../api";
import { uk } from "../i18n/uk";
import { FREE_COLOR, NO_DATA_COLOR, OCCUPANCY_STOPS, type ColorMode } from "./layers";

/** Gradient bar and labels: low = free places, high = almost full. */
function OccupancyLegend() {
  const gradient = `linear-gradient(to right, ${OCCUPANCY_STOPS.map(
    ([at, color]) => `${color} ${at * 100}%`,
  ).join(", ")})`;
  return (
    <section aria-labelledby="legend-title">
      <h2 id="legend-title" className="mb-2 text-sm font-semibold">
        {uk.legend.occupancyTitle}
      </h2>
      <div
        aria-hidden="true"
        className="h-3 w-full rounded-full"
        style={{ background: gradient }}
      />
      <div className="mt-1 flex justify-between text-xs text-ink-muted">
        <span>0% — {uk.legend.occupancyLow}</span>
        <span>100% — {uk.legend.occupancyHigh}</span>
      </div>
      <p className="mt-2 flex items-center gap-2 text-sm">
        <span
          aria-hidden="true"
          className="inline-block h-1.5 w-8 rounded-full"
          style={{ background: NO_DATA_COLOR }}
        />
        {uk.legend.occupancyNone}
      </p>
    </section>
  );
}

/** Legend: every zone has a color AND a text label with its price, so color is not the only signal. */
export function Legend({ colorMode }: { colorMode: ColorMode }) {
  const zones = useQuery({ queryKey: ["zones"], queryFn: fetchZones, staleTime: 5 * 60_000 });

  if (colorMode === "occupancy") return <OccupancyLegend />;

  return (
    <section aria-labelledby="legend-title">
      <h2 id="legend-title" className="mb-2 text-sm font-semibold">
        {uk.legend.title}
      </h2>
      <ul className="space-y-1.5 text-sm">
        {zones.data?.map((zone) => (
          <li key={zone.code} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-8 shrink-0 rounded-full"
              style={{ background: zone.color }}
            />
            <span>
              {zone.name} — {uk.legend.perHour(zone.rateUahPerHour)}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-block h-0 w-8 shrink-0 border-t-[3px] border-dashed"
            style={{ borderColor: FREE_COLOR }}
          />
          <span>
            {uk.legend.free} ({uk.legend.freeHint})
          </span>
        </li>
      </ul>
      {zones.isError && <p className="mt-2 text-sm text-ink-muted">{uk.panel.error}</p>}
    </section>
  );
}
