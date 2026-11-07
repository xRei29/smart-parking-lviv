// Texts for the result cards, built from the API numbers.
import type { Plan, PlanLabel } from "../api";
import { t } from "../i18n";

/** 45 -> "45 хв"; 90 -> "1 год 30 хв"; 120 -> "2 год". */
export function formatDuration(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return t("units.min", { n: m });
  return m === 0
    ? t("units.hour", { n: h })
    : `${t("units.hour", { n: h })} ${t("units.min", { n: m })}`;
}

/** 60 -> "60 грн"; 12.5 -> "12,5 грн"; 0 -> "0 грн". */
export function formatUah(amount: number): string {
  const rounded = amount >= 100 ? Math.round(amount) : Math.round(amount * 10) / 10;
  return t("units.uah", { n: String(rounded).replace(".", ",") });
}

/** Average simulated occupancy over the groups of a plan, in whole percent. */
export function averageOccupancyPercent(plan: Plan): number {
  if (plan.groups.length === 0) return 0;
  const sum = plan.groups.reduce((acc, g) => acc + g.occupancy, 0);
  return Math.round((sum / plan.groups.length) * 100);
}

/** "7 хв пішки, 60 грн, завантаженість 72%" */
export function planSummary(plan: Plan): string {
  return t("plan.summary", {
    walk: formatDuration(plan.walkMinTotal),
    fee: formatUah(plan.feeUah),
    occupancy: averageOccupancyPercent(plan),
  });
}

export function planTitle(label: PlanLabel): string {
  return t(`plan.label.${label}`);
}
