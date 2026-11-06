import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { fetchZones } from "../api";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { FREE_COLOR, NO_DATA_COLOR, OCCUPANCY_STOPS, type ColorMode } from "./layers";

/** Gradient bar and labels: low = free places, high = almost full. */
function OccupancyLegend() {
  const { t } = useTranslation();
  const gradient = `linear-gradient(to right, ${OCCUPANCY_STOPS.map(
    ([at, color]) => `${color} ${at * 100}%`,
  ).join(", ")})`;
  return (
    <div>
      <div
        aria-hidden="true"
        className="h-3 w-full rounded-full"
        style={{ background: gradient }}
      />
      <div className="mt-1 flex justify-between text-xs text-ink-muted">
        <span>0% — {t("legend.occupancyLow")}</span>
        <span>100% — {t("legend.occupancyHigh")}</span>
      </div>
      <p className="mt-2 flex items-center gap-2 text-sm">
        <span
          aria-hidden="true"
          className="inline-block h-1.5 w-8 rounded-full"
          style={{ background: NO_DATA_COLOR }}
        />
        {t("legend.occupancyNone")}
      </p>
    </div>
  );
}

function ZoneLegend() {
  const { t } = useTranslation();
  const zones = useQuery({ queryKey: ["zones"], queryFn: fetchZones, staleTime: 5 * 60_000 });

  return (
    <>
      <ul className="space-y-1.5 text-sm">
        {zones.data?.map((zone) => (
          <li key={zone.code} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-8 shrink-0 rounded-full"
              style={{ background: zone.color }}
            />
            <span>
              {zone.name} — {t("legend.perHour", { rate: zone.rateUahPerHour })}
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
            {t("legend.free")} ({t("legend.freeHint")})
          </span>
        </li>
      </ul>
      {zones.isError && <p className="mt-2 text-sm text-ink-muted">{t("panel.error")}</p>}
    </>
  );
}

/**
 * Legend: every zone has a color AND a text label with its price, so color is not the only signal.
 * On phones it is collapsed by default to leave room for the map.
 */
export function Legend({ colorMode }: { colorMode: ColorMode }) {
  const { t } = useTranslation();
  const isDesktop = useIsDesktop();
  const title = colorMode === "occupancy" ? t("legend.occupancyTitle") : t("legend.title");

  return (
    <details open={isDesktop} className="mt-1">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
        {title}
      </summary>
      <div className="pb-1 pt-1">
        {colorMode === "occupancy" ? <OccupancyLegend /> : <ZoneLegend />}
        <p className="mt-2 text-xs text-ink-muted">{t("legend.cluster")}</p>
      </div>
    </details>
  );
}
