import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { fetchZones } from "../api";
import { useTheme } from "../theme/ThemeProvider";
import { mapColors, OCCUPANCY_STOPS, type ColorMode } from "./layers";

/** Gradient bar and labels: low = free places, high = almost full. */
function OccupancyLegend() {
  const { t } = useTranslation();
  const colors = mapColors(useTheme().resolved);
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
          style={{ background: colors.noData }}
        />
        {t("legend.occupancyNone")}
      </p>
    </div>
  );
}

function ZoneLegend() {
  const { t } = useTranslation();
  const colors = mapColors(useTheme().resolved);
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
            style={{ borderColor: colors.free }}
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

/** Legend: every zone has a color AND a text label with its price, so color is not the only signal. */
export function Legend({ colorMode }: { colorMode: ColorMode }) {
  const { t } = useTranslation();
  const title = colorMode === "occupancy" ? t("legend.occupancyTitle") : t("legend.title");

  return (
    <div className="pt-1">
      <p className="eyebrow mb-2">{title}</p>
      {colorMode === "occupancy" ? <OccupancyLegend /> : <ZoneLegend />}
      <p className="mt-3 text-xs text-ink-muted">{t("legend.cluster")}</p>
    </div>
  );
}
