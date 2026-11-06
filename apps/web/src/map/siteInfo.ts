// Pure functions that turn site properties into the texts shown in the details panel.
import type { SiteProperties } from "../api";
import { t } from "../i18n";

/** 0.724 -> "72%"; null (no data) -> null. */
export function formatPercent(occupancy: number | null): string | null {
  if (occupancy === null || !Number.isFinite(occupancy)) return null;
  return `${Math.round(Math.min(1, Math.max(0, occupancy)) * 100)}%`;
}

/** Plain-words load level, so the number does not rely on color alone. */
export function occupancyLevel(occupancy: number | null): string | null {
  if (occupancy === null) return null;
  if (occupancy < 0.4) return t("site.levelFree");
  if (occupancy < 0.75) return t("site.levelBusy");
  return t("site.levelFull");
}

/** Where the number of places for people with disabilities comes from. */
export function disabledSourceNote(source: SiteProperties["sourceDisabled"]): string {
  if (source === "official") return t("site.disabledOfficial");
  if (source === "osm") return t("site.disabledOsm");
  return t("site.disabledModelled");
}

/** Whether the total capacity is official, tagged in OSM or our estimate. */
export function capacityNote(quality: SiteProperties["quality"]): string {
  if (quality === "official") return t("site.capacityOfficial");
  if (quality === "tagged") return t("site.capacityTagged");
  return t("site.capacityEstimated");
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

/** Title and subtitle of the panel: the address if it differs from the name. */
export function siteTitle(p: Pick<SiteProperties, "name" | "address">): {
  title: string;
  subtitle: string | null;
} {
  const title = p.name;
  const subtitle = p.address && p.address !== p.name ? p.address : null;
  return { title, subtitle };
}
