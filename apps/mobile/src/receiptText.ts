import type { TFunction } from "i18next";
import { formatDateTime, type Payment } from "@smart-parking/shared";
import { formatUah } from "./format";

const BRAND: Record<string, string> = { visa: "Visa", mastercard: "Mastercard" };

/** "Visa •••• 4242", or null when the payment has no card. */
export function cardText(payment: Pick<Payment, "cardBrand" | "cardLast4">): string | null {
  if (!payment.cardLast4) return null;
  return `${BRAND[payment.cardBrand ?? ""] ?? ""} •••• ${payment.cardLast4}`.trim();
}

/** What a payment was for: a session, a fine or a prepaid order. */
export function paymentTarget(payment: Payment, t: TFunction): string {
  if (payment.targetType === "fine") return t("payments.forFine", { id: payment.targetId });
  if (payment.targetType === "order") return t("payments.forOrder", { id: payment.targetId });
  return t("payments.forSession", { id: payment.targetId });
}

/** The receipt as plain text, for "Share" (a messenger, the mail, notes). */
export function receiptMessage(payment: Payment, what: string, t: TFunction): string {
  const card = cardText(payment);
  return [
    t("pay.receipt.title"),
    `${t("pay.receipt.number")}: ${payment.receiptNo}`,
    `${t("pay.receipt.for")}: ${what}`,
    ...(card ? [`${t("pay.receipt.card")}: ${card}`] : []),
    `${t("pay.receipt.date")}: ${formatDateTime(payment.createdAt)}`,
    `${t("pay.receipt.total")}: ${formatUah(payment.amountUah)}`,
  ].join("\n");
}
