import { useQuery } from "@tanstack/react-query";
import { fetchZones } from "../api";
import { uk } from "../i18n/uk";
import { FREE_COLOR } from "./layers";

/** Legend: every zone has a color AND a text label with its price, so color is not the only signal. */
export function Legend() {
  const zones = useQuery({ queryKey: ["zones"], queryFn: fetchZones, staleTime: 5 * 60_000 });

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
              className="inline-block h-1.5 w-8 rounded-full"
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
            className="inline-block h-0 w-8 border-t-[3px] border-dashed"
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
