// Texts about a parking site that the site and the app show the same way.
import type { SiteProperties } from "./types";

/** i18n key of the load level in plain words, so the number does not rely on color alone. */
export function occupancyLevelKey(occupancy: number | null): string | null {
  if (occupancy === null) return null;
  if (occupancy < 0.4) return "site.levelFree";
  if (occupancy < 0.75) return "site.levelBusy";
  return "site.levelFull";
}

/** Title and subtitle of a site card: the address only if it differs from the name. */
export function siteTitle(p: Pick<SiteProperties, "name" | "address">): {
  title: string;
  subtitle: string | null;
} {
  const title = p.name;
  const subtitle = p.address && p.address !== p.name ? p.address : null;
  return { title, subtitle };
}

/** i18n key of where the total number of places comes from: the city, OSM tags or our estimate. */
export function capacityNoteKey(quality: SiteProperties["quality"]): string {
  if (quality === "official") return "site.capacityOfficial";
  if (quality === "tagged") return "site.capacityTagged";
  return "site.capacityEstimated";
}
