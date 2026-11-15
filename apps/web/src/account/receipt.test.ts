import { describe, expect, it } from "vitest";
import type { Payment } from "./accountApi";
import { paymentsCsv, receiptHtml } from "./receipt";

const payment: Payment = {
  id: 7,
  targetType: "session",
  targetId: 5,
  amountUah: 60,
  status: "SUCCEEDED",
  providerRef: "fake_7",
  failureReason: null,
  cardBrand: "visa",
  cardLast4: "4242",
  receiptNo: "SP-2026-000007",
  createdAt: "2026-11-15T10:00:00.000Z",
};

const labels = {
  title: "Квитанція",
  what: "За що",
  card: "Картка",
  number: "№ квитанції",
  date: "Дата",
  total: "Разом",
  thanks: "Дякуємо!",
  service: "Smart Parking Lviv",
};

describe("receiptHtml", () => {
  it("contains the receipt number, the amount and only the last 4 digits of the card", () => {
    const html = receiptHtml(payment, "Паркування №5", labels);
    expect(html).toContain("SP-2026-000007");
    expect(html).toContain("60.00 UAH");
    expect(html).toContain("Visa •••• 4242");
    expect(html).not.toMatch(/\d{12}/);
  });

  it("escapes text that came from outside", () => {
    const html = receiptHtml(payment, '<script>alert("x")</script>', labels);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&#60;script&#62;");
  });
});

describe("paymentsCsv", () => {
  it("has a header, one line per payment and a BOM for Excel", () => {
    const csv = paymentsCsv([payment, { ...payment, id: 8, receiptNo: "SP-2026-000008" }]);
    expect(
      csv.startsWith(
        `${String.fromCharCode(0xfeff)}receipt,date,type,target,amount_uah,status,card`,
      ),
    ).toBe(true);
    expect(csv.trim().split("\r\n")).toHaveLength(3);
    expect(csv).toContain(
      "SP-2026-000007,2026-11-15T10:00:00.000Z,session,5,60.00,SUCCEEDED,visa 4242",
    );
  });

  it("neutralises cells that start like a spreadsheet formula", () => {
    const csv = paymentsCsv([{ ...payment, receiptNo: "=HYPERLINK(1)" }]);
    expect(csv).toContain("'=HYPERLINK(1)");
  });
});
