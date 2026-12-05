import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import type { Payment } from "@smart-parking/shared";
import { cardText, paymentTarget } from "./receiptText";

// a fake translator: shows the key and the parameters, so the test does not depend on the texts
const t = ((key: string, params?: Record<string, unknown>) =>
  `${key}${params ? JSON.stringify(params) : ""}`) as unknown as TFunction;

const payment = (change: Partial<Payment>) =>
  ({ targetType: "session", targetId: 7, cardBrand: null, cardLast4: null, ...change }) as Payment;

describe("receipt text", () => {
  it("names the card with its brand, or nothing without a card", () => {
    expect(cardText({ cardBrand: "visa", cardLast4: "4242" })).toBe("Visa •••• 4242");
    expect(cardText({ cardBrand: null, cardLast4: "4242" })).toBe("•••• 4242");
    expect(cardText({ cardBrand: "visa", cardLast4: null })).toBeNull();
  });

  it("says what was paid for: a session, a fine or an order", () => {
    expect(paymentTarget(payment({}), t)).toBe('payments.forSession{"id":7}');
    expect(paymentTarget(payment({ targetType: "fine" }), t)).toBe('payments.forFine{"id":7}');
    expect(paymentTarget(payment({ targetType: "order" }), t)).toBe('payments.forOrder{"id":7}');
  });
});
