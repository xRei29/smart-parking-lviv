// Property tests (fast-check): rules that must hold for ANY session, not only for hand-picked ones.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeFee, type Tariff } from "./computeFee.js";
import { parseSchedule } from "./schedule.js";

const tariff: Tariff = {
  rateUahPerHour: 45,
  billingStepMin: 15,
  paidWindows: [parseSchedule("Пн.–пт. 08:00–20:00")],
};
const HOLIDAYS = new Set(["2026-08-24", "2026-12-25"]);

// Instants over 2026, whole minutes (the app works with minutes), including both DST changes.
const START_2026 = Date.UTC(2026, 0, 1);
const MINUTES_IN_2026 = 365 * 24 * 60;
const instant = fc
  .integer({ min: 0, max: MINUTES_IN_2026 })
  .map((m) => new Date(START_2026 + m * 60_000));
const duration = (maxHours: number) =>
  fc.integer({ min: 0, max: maxHours * 60 }).map((m) => m * 60_000);

const EPSILON = 0.011; // prices are rounded to kopecks

describe("computeFee properties", () => {
  it("the fee never decreases when the session gets longer", () => {
    fc.assert(
      fc.property(instant, duration(72), duration(72), (start, d1, extra) => {
        const shorter = computeFee(tariff, start, new Date(start.getTime() + d1), HOLIDAYS);
        const longer = computeFee(tariff, start, new Date(start.getTime() + d1 + extra), HOLIDAYS);
        expect(longer.feeUah).toBeGreaterThanOrEqual(shorter.feeUah);
        expect(longer.paidMinutes).toBeGreaterThanOrEqual(shorter.paidMinutes);
      }),
      { numRuns: 300 },
    );
  });

  it("on a winter weekday night (20:00-08:00) the fee is exactly 0", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 12 * 60 }),
        (weeks, nightMinutes) => {
          // Monday 2026-01-05 plus whole weeks; 20:00 local time = 18:00 UTC (winter time, UTC+2).
          const start = new Date(Date.UTC(2026, 0, 5, 18) + weeks * 7 * 24 * 3600_000);
          const end = new Date(start.getTime() + nightMinutes * 60_000); // at most until 08:00
          expect(computeFee(tariff, start, end).feeUah).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("on a public holiday the fee is exactly 0", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...HOLIDAYS),
        fc.integer({ min: 0, max: 21 * 60 }),
        (day, minutes) => {
          // From local midnight; at most 21 hours keeps the session inside that day.
          const start = new Date(`${day}T00:00:00+03:00`);
          const end = new Date(start.getTime() + minutes * 60_000);
          expect(computeFee(tariff, start, end, HOLIDAYS).feeUah).toBe(0);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("splitting a session never makes it cheaper: fee(a,c) <= fee(a,b) + fee(b,c)", () => {
    fc.assert(
      fc.property(instant, duration(72), duration(72), (a, d1, d2) => {
        const b = new Date(a.getTime() + d1);
        const c = new Date(b.getTime() + d2);
        const whole = computeFee(tariff, a, c, HOLIDAYS).feeUah;
        const parts =
          computeFee(tariff, a, b, HOLIDAYS).feeUah + computeFee(tariff, b, c, HOLIDAYS).feeUah;
        expect(whole).toBeLessThanOrEqual(parts + EPSILON);
      }),
      { numRuns: 300 },
    );
  });

  it("paid minutes are additive over consecutive sessions", () => {
    fc.assert(
      fc.property(instant, duration(72), duration(72), (a, d1, d2) => {
        const b = new Date(a.getTime() + d1);
        const c = new Date(b.getTime() + d2);
        const whole = computeFee(tariff, a, c, HOLIDAYS).paidMinutes;
        const parts =
          computeFee(tariff, a, b, HOLIDAYS).paidMinutes +
          computeFee(tariff, b, c, HOLIDAYS).paidMinutes;
        expect(whole).toBeCloseTo(parts, 6);
      }),
      { numRuns: 300 },
    );
  });

  it("paid minutes never exceed the session length, and billed minutes are a multiple of the step", () => {
    fc.assert(
      fc.property(instant, duration(96), (start, length) => {
        const r = computeFee(tariff, start, new Date(start.getTime() + length), HOLIDAYS);
        expect(r.paidMinutes).toBeLessThanOrEqual(length / 60_000 + 1e-9);
        expect(r.billedMinutes % tariff.billingStepMin).toBe(0);
        expect(r.billedMinutes).toBeGreaterThanOrEqual(r.paidMinutes);
      }),
      { numRuns: 300 },
    );
  });
});
