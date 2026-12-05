import { useTranslation } from "react-i18next";
import {
  reasonText,
  zoneLabel,
  type PlanLabel,
  type PlanResponse,
  type ReasonFormat,
} from "@smart-parking/shared";
import type { Plan } from "../api";
import { formatDuration, formatUah, planSummary, planTitle } from "./format";
import { ParkingOrder } from "../account/ParkingOrder";
import { mapColors } from "../map/layers";
import { useTheme } from "../theme/ThemeProvider";
import { groupColor } from "./routes";

interface Props {
  result: PlanResponse;
  selectedLabel: PlanLabel | null;
  onSelect: (label: PlanLabel) => void;
}

/** The number formats of the cards, in the language of the page. */
const FORMAT: ReasonFormat = {
  min: (minutes) => formatDuration(minutes),
  duration: formatDuration,
  uah: formatUah,
};

/** Up to three cards (cheapest / balanced / closest). The chosen card is shown on the map. */
export function ResultCards({ result, selectedLabel, onSelect }: Props) {
  const { t } = useTranslation();

  if (result.plans.length === 0) {
    const reason = result.meta.reason ?? "no_feasible_parking";
    return (
      <p role="status" className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
        {t(`plan.empty.${reason}`)}
      </p>
    );
  }

  return (
    <section aria-labelledby="plan-title">
      <h2 id="plan-title" className="mb-2 text-sm font-semibold">
        {t("plan.title")}
      </h2>
      {result.meta.degraded && (
        <p className="mb-2 rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text">
          {t("plan.degraded")}
        </p>
      )}
      <ul className="space-y-2">
        {result.plans.map((plan) => (
          <li key={plan.label}>
            <PlanCard
              plan={plan}
              selected={plan.label === selectedLabel}
              onSelect={() => onSelect(plan.label)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-muted">
        {t("plan.map")} · {t("plan.walkLimitUsed", { n: result.meta.walkLimitMin })}
      </p>
    </section>
  );
}

function PlanCard({
  plan,
  selected,
  onSelect,
}: {
  plan: Plan;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme().resolved;
  return (
    <div
      className={`rounded-card border p-3 ${selected ? "border-2 border-accent" : "border-line"}`}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="block w-full text-left"
      >
        <span className="block font-semibold">{planTitle(plan.label)}</span>
        <span className="block text-sm">{planSummary(plan)}</span>
        <span className="block text-xs text-ink-muted">
          {t("plan.parkings", { n: plan.groups.length })} ·{" "}
          {t("plan.total", { cost: formatUah(plan.totalCostUah) })}
        </span>
      </button>

      {selected && (
        <ol className="mt-3 space-y-3">
          {plan.groups.map((group, index) => (
            <li key={group.parking.siteId + ":" + index} className="border-t border-line pt-2">
              <p className="flex items-start gap-2 text-sm font-medium">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-bold"
                  style={{
                    backgroundColor: groupColor(index, theme),
                    color: mapColors(theme).parkingMarkerText,
                  }}
                >
                  P
                </span>
                <span>{t("plan.parking", { n: index + 1, name: group.parking.name })}</span>
              </p>
              <p className="text-xs text-ink-muted">
                {group.parking.zoneName && group.parking.rateUahPerHour !== null
                  ? t("plan.zone", {
                      zone: zoneLabel(group.parking.zone, group.parking.zoneName, t),
                      rate: formatUah(group.parking.rateUahPerHour),
                    })
                  : t("plan.freeZone")}
                {" · "}
                {formatDuration(group.stayMin)}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                {group.why.map((reason, i) => (
                  <li key={`${reason.code}:${i}`}>
                    {reasonText(reason, (key, options) => t(key, options), FORMAT)}
                  </li>
                ))}
              </ul>
              {group.parking.zone !== null && (
                <div className="mt-3 border-t border-line pt-3">
                  <ParkingOrder siteId={group.parking.siteId} />
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
