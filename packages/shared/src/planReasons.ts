import type { PlanReason } from "./types";

/** `t` of i18next (or any function with the same shape). */
export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Number formats of the screen: they know the UI language ("5 min" / "5 хв"). */
export interface ReasonFormat {
  min(minutes: number): string;
  duration(minutes: number): string;
  uah(amount: number): string;
}

/**
 * "Zone II" / "II зона": a roman-numeral zone gets its name in the UI language; any other zone
 * (and a missing code) keeps the name from the data.
 */
export function zoneLabel(code: string | null, name: string | null, t: Translate): string {
  if (code && /^[IVX]+$/.test(code)) return t("site.zoneN", { code });
  return name ?? code ?? "";
}

/** The sentence for one reason of a plan, in the language of `t`. */
export function reasonText(reason: PlanReason, t: Translate, f: ReasonFormat): string {
  const p = reason.params;
  const num = (key: string): number => Number(p[key] ?? 0);
  const text = (key: string): string => String(p[key] ?? "");
  const zone = zoneLabel(text("zoneCode") || null, text("zone") || null, t);
  const key = `plan.why.${reason.code}`;

  switch (reason.code) {
    case "walk_single":
      return t(key, {
        label: text("label"),
        farthest: f.min(num("farthest")),
        total: f.min(num("total")),
      });
    case "walk_multi":
      return t(key, { farthest: f.min(num("farthest")), total: f.min(num("total")) });
    case "one_parking_many":
      return t(key, {
        count: num("count"),
        maxLeg: f.min(num("maxLeg")),
        limit: f.min(num("limit")),
      });
    case "free_site":
      return t(key);
    case "tariff_off":
      return t(key, { zone });
    case "pay":
      return t(key, {
        fee: f.uah(num("fee")),
        duration: f.duration(num("minutes")),
        rate: f.uah(num("rate")),
        zone,
      });
    case "occupancy_known":
    case "occupancy_unknown":
      return t(key, { percent: num("percent"), search: f.min(num("search")) });
    case "value":
      return t(key, { value: f.uah(num("valuePerMin")), cost: f.uah(num("cost")) });
    case "drive_from_previous":
      return t(key, { minutes: f.min(num("minutes")) });
    case "split_no_path":
      return t(key, { from: text("from"), to: text("to") });
    case "split_over_limit":
      return t(key, {
        from: text("from"),
        to: text("to"),
        leg: f.min(num("leg")),
        limit: f.min(num("limit")),
      });
    case "split_no_common":
      return t(key, { limit: f.min(num("limit")) });
  }
}
