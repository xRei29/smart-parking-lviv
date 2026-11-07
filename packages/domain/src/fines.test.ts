import { describe, expect, it } from "vitest";
import { DEFAULT_FINE_CONFIG, fineAmountDue, fineDueAt } from "./fines.js";

const issuedAt = new Date("2026-06-01T10:00:00Z");
const fine = { amountUah: 400, issuedAt };
const day = 24 * 3600 * 1000;

describe("fineAmountDue", () => {
  it("halves the amount right after the fine is issued", () => {
    expect(fineAmountDue(fine, issuedAt)).toMatchObject({ amountUah: 200, discounted: true });
  });

  it("keeps the discount through day 10 and drops it right after", () => {
    const lastMoment = new Date(issuedAt.getTime() + 10 * day);
    expect(fineAmountDue(fine, lastMoment).amountUah).toBe(200);
    expect(fineAmountDue(fine, new Date(lastMoment.getTime() + 1)).amountUah).toBe(400);
    expect(fineAmountDue(fine, new Date(lastMoment.getTime() + 1)).discounted).toBe(false);
  });

  it("tells when the discount ends", () => {
    expect(fineAmountDue(fine, issuedAt).discountUntil.toISOString()).toBe(
      "2026-06-11T10:00:00.000Z",
    );
  });

  it("rounds to kopecks and accepts another config", () => {
    const config = { ...DEFAULT_FINE_CONFIG, discountPercent: 33 };
    expect(fineAmountDue({ amountUah: 100, issuedAt }, issuedAt, config).amountUah).toBe(67);
    expect(fineAmountDue({ amountUah: 10.01, issuedAt }, issuedAt, config).amountUah).toBe(6.71);
  });
});

describe("fineDueAt", () => {
  it("is 30 days after the issue date", () => {
    expect(fineDueAt(issuedAt).toISOString()).toBe("2026-07-01T10:00:00.000Z");
  });
});
