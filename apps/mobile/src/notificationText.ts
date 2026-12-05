import type { TFunction } from "i18next";
import type { AppNotification } from "@smart-parking/shared";
import { formatUah } from "./format";

/** Text of a notification by its kind; `data` fills the placeholders. */
export function notificationText(n: AppNotification, t: TFunction): string {
  const data = n.data as Record<string, string | number | null>;
  switch (n.kind) {
    case "expiring":
      return t("bell.expiring", { site: data["siteName"], left: data["leftMin"] });
    case "expired":
      return t("bell.expired", { site: data["siteName"] });
    case "stay_limit":
      return t("bell.stayLimit", {
        site: data["siteName"],
        left: Math.max(0, Number(data["maxStayMin"]) - Number(data["elapsedMin"])),
      });
    case "long_stay":
      return t("bell.longStay", {
        site: data["siteName"],
        hours: Math.floor(Number(data["elapsedMin"]) / 60),
      });
    case "autopay_paid":
      return t("bell.autopay", {
        amount: formatUah(Number(data["amountUah"])),
        card: data["cardLast4"] ?? "",
      });
  }
}
