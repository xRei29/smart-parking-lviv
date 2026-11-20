import i18n from "./i18n";

/** 45 -> "45 хв"; 90 -> "1 год 30 хв"; 120 -> "2 год". */
export function formatDuration(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return i18n.t("units.min", { n: m });
  return m === 0
    ? i18n.t("units.hour", { n: h })
    : `${i18n.t("units.hour", { n: h })} ${i18n.t("units.min", { n: m })}`;
}

/** 60 -> "60 грн"; 12.5 -> "12,5 грн". */
export function formatUah(amount: number): string {
  const rounded = amount >= 100 ? Math.round(amount) : Math.round(amount * 10) / 10;
  return i18n.t("units.uah", { n: String(rounded).replace(".", ",") });
}
