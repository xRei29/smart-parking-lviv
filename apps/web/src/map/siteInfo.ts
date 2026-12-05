// Pure functions that turn site properties into the texts shown in the details panel.
import { capacityNoteKey, occupancyLevelKey } from "@smart-parking/shared";
import type { SiteProperties } from "../api";
import { t } from "../i18n";

export { siteTitle } from "@smart-parking/shared";

/** 0.724 -> "72%"; null (no data) -> null. */
export function formatPercent(occupancy: number | null): string | null {
  if (occupancy === null || !Number.isFinite(occupancy)) return null;
  return `${Math.round(Math.min(1, Math.max(0, occupancy)) * 100)}%`;
}

/** Plain-words load level, so the number does not rely on color alone. */
export function occupancyLevel(occupancy: number | null): string | null {
  const key = occupancyLevelKey(occupancy);
  return key === null ? null : t(key);
}

/** Where the number of places for people with disabilities comes from. */
export function disabledSourceNote(source: SiteProperties["sourceDisabled"]): string {
  if (source === "official") return t("site.disabledOfficial");
  if (source === "osm") return t("site.disabledOsm");
  return t("site.disabledModelled");
}

/** Whether the total capacity is official, tagged in OSM or our estimate. */
export function capacityNote(quality: SiteProperties["quality"]): string {
  return t(capacityNoteKey(quality));
}

/** "45 грн/год" or "Безкоштовно" for sites outside the tariff zones. */
export function priceText(rate: number | null): string {
  return rate === null ? t("site.free") : t("legend.perHour", { rate });
}

/** "Платний час зараз" / "Зараз безкоштовно" (outside paid hours or on a holiday). */
export function paidNowText(p: Pick<SiteProperties, "rateUahPerHour" | "paidNow">): string | null {
  if (p.rateUahPerHour === null) return null;
  return p.paidNow ? t("site.paidNow") : t("site.notPaidNow");
}
