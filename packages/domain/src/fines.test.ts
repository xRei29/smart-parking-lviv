import { describe, expect, it } from "vitest";
import {
  DEFAULT_FINE_CONFIG,
  escalationWindowStart,
  fineAmountDue,
  fineBaseAmount,
  fineDueAt,
} from "./fines.js";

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

describe("fineBaseAmount (growing fines)", () => {
  it("is 400 for the first two fines, then grows up to the ceiling", () => {
    const amounts = [0, 1, 2, 3, 4].map((prior) => fineBaseAmount(prior));
    expect(amounts).toEqual([400, 400, 600, 800, 1000]);
  });

  it("stays at the ceiling for any larger number", () => {
    expect(fineBaseAmount(5)).toBe(1000);
    expect(fineBaseAmount(100)).toBe(1000);
  });

  it("treats a negative or fractional count as the nearest valid one", () => {
    expect(fineBaseAmount(-3)).toBe(400);
    expect(fineBaseAmount(2.9)).toBe(600);
  });

  it("follows another config", () => {
    const config = { ...DEFAULT_FINE_CONFIG, escalationUah: [100, 150] };
    expect([0, 1, 7].map((n) => fineBaseAmount(n, config))).toEqual([100, 150, 150]);
  });
});

describe("escalationWindowStart", () => {
  it("is 12 months before the new fine", () => {
    const at = new Date("2026-11-14T10:00:00Z");
    expect(escalationWindowStart(at).toISOString()).toBe("2025-11-14T10:00:00.000Z");
  });
});
