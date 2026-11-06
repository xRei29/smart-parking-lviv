import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { computeFee, type Tariff } from "./computeFee.js";
import { parseSchedule } from "./schedule.js";

/** Local Lviv time -> instant. */
const local = (iso: string): Date => DateTime.fromISO(iso, { zone: "Europe/Kyiv" }).toJSDate();

/** Demo tariff of PLAN.md §6: paid 08:00-20:00 every day, 15-minute step. */
const daily: Tariff = {
  rateUahPerHour: 30,
  billingStepMin: 15,
  paidWindows: [parseSchedule("Щоденно 08:00–20:00")],
};
const weekdaysOnly: Tariff = { ...daily, paidWindows: [parseSchedule("Пн.–пт. 08:00–20:00")] };

const minutes = (a: Date, b: Date): number => (b.getTime() - a.getTime()) / 60_000;

describe("computeFee: required scenarios (PLAN.md §6)", () => {
  it("weekday 18:00-22:00 -> 120 paid minutes and 120 free", () => {
    const r = computeFee(daily, local("2026-11-09T18:00"), local("2026-11-09T22:00"));
    expect(r.paidMinutes).toBe(120);
    const free = r.intervals.filter((i) => !i.paid).reduce((s, i) => s + minutes(i.from, i.to), 0);
    expect(free).toBe(120);
    expect(r.feeUah).toBe(60); // 2 h x 30
  });

  it("weekday 22:00-06:00 -> 0 UAH", () => {
    const r = computeFee(daily, local("2026-11-09T22:00"), local("2026-11-10T06:00"));
    expect(r.paidMinutes).toBe(0);
    expect(r.feeUah).toBe(0);
    expect(r.intervals).toHaveLength(1);
    expect(r.intervals[0]!.paid).toBe(false);
  });

  it("19:50 -> 08:10 next day -> 20 paid minutes before rounding", () => {
    const r = computeFee(daily, local("2026-11-09T19:50"), local("2026-11-10T08:10"));
    expect(r.paidMinutes).toBe(20);
    expect(r.billedMinutes).toBe(30); // 20 rounded up to the 15-minute step
    expect(r.feeUah).toBe(15);
  });

  it("07:50-08:10 -> 10 paid minutes", () => {
    const r = computeFee(daily, local("2026-11-09T07:50"), local("2026-11-09T08:10"));
    expect(r.paidMinutes).toBe(10);
    expect(r.billedMinutes).toBe(15);
  });

  it("29.03.2026 02:30-09:00 (daylight saving jump) -> exactly 60 paid minutes", () => {
    const start = local("2026-03-29T02:30");
    const end = local("2026-03-29T09:00");
    // Only 5 h 30 min - 1 h = 4 h 30 min of clock time passes between 02:30 and 09:00.
    expect(minutes(start, end)).toBe(330);
    const r = computeFee(daily, start, end);
    expect(r.paidMinutes).toBe(60);
    expect(r.feeUah).toBe(30);
  });

  it("a holiday 10:00-15:00 -> 0 UAH", () => {
    const r = computeFee(
      daily,
      local("2026-08-24T10:00"),
      local("2026-08-24T15:00"),
      new Set(["2026-08-24"]),
    );
    expect(r.paidMinutes).toBe(0);
    expect(r.feeUah).toBe(0);
  });

  it("three days in a row -> 3 x 720 paid minutes", () => {
    const r = computeFee(daily, local("2026-11-09T00:00"), local("2026-11-12T00:00"));
    expect(r.paidMinutes).toBe(3 * 720);
    expect(r.feeUah).toBe(3 * 12 * 30);
  });
});

describe("computeFee: other rules", () => {
  it("rounds the sum up once, not each day separately", () => {
    // 10 paid minutes on each of two days: 20 minutes together -> 30 billed (not 15 + 15 = 30 here,
    // but 7 + 7 = 14 -> 15, not 15 + 15).
    const r = computeFee(daily, local("2026-11-09T19:53"), local("2026-11-10T08:07"));
    expect(r.paidMinutes).toBe(14);
    expect(r.billedMinutes).toBe(15);
  });

  it("an exact multiple of the step is not rounded further", () => {
    const r = computeFee(daily, local("2026-11-09T10:00"), local("2026-11-09T10:45"));
    expect(r.billedMinutes).toBe(45);
    expect(r.feeUah).toBe(22.5);
  });

  it("Monday-Friday tariffs are free on Saturday and Sunday", () => {
    const sat = computeFee(weekdaysOnly, local("2026-11-14T10:00"), local("2026-11-14T15:00"));
    expect(sat.feeUah).toBe(0);
    const fri = computeFee(weekdaysOnly, local("2026-11-13T10:00"), local("2026-11-13T15:00"));
    expect(fri.feeUah).toBe(150);
  });

  it("a day on which the clocks go back (25.10.2026, 25 hours) still has 720 paid minutes", () => {
    const r = computeFee(daily, local("2026-10-25T00:00"), local("2026-10-26T00:00"));
    expect(r.paidMinutes).toBe(720);
  });

  it("two windows in one day are both charged and not double counted", () => {
    const split: Tariff = {
      ...daily,
      paidWindows: [
        { days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "12:00" },
        { days: [1, 2, 3, 4, 5, 6, 7], from: "11:00", to: "14:00" }, // overlaps the first
      ],
    };
    const r = computeFee(split, local("2026-11-09T00:00"), local("2026-11-10T00:00"));
    expect(r.paidMinutes).toBe(6 * 60); // 08:00-14:00
  });

  it("returns an empty result for an empty or reversed session", () => {
    const t = local("2026-11-09T10:00");
    expect(computeFee(daily, t, t)).toEqual({
      paidMinutes: 0,
      billedMinutes: 0,
      feeUah: 0,
      intervals: [],
    });
    expect(computeFee(daily, t, local("2026-11-09T09:00")).feeUah).toBe(0);
  });

  it("the interval breakdown covers the whole session without gaps or overlaps", () => {
    const start = local("2026-11-09T06:30");
    const end = local("2026-11-10T09:15");
    const { intervals } = computeFee(daily, start, end);
    expect(intervals[0]!.from).toEqual(start);
    expect(intervals[intervals.length - 1]!.to).toEqual(end);
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]!.from).toEqual(intervals[i - 1]!.to);
      expect(intervals[i]!.paid).not.toBe(intervals[i - 1]!.paid); // neighbours always alternate
    }
  });

  it("rejects an invalid tariff", () => {
    const t = local("2026-11-09T10:00");
    const later = local("2026-11-09T11:00");
    expect(() => computeFee({ ...daily, billingStepMin: 0 }, t, later)).toThrow(RangeError);
    expect(() => computeFee({ ...daily, rateUahPerHour: -1 }, t, later)).toThrow(RangeError);
    expect(() =>
      computeFee({ ...daily, paidWindows: [{ days: [1], from: "20:00", to: "08:00" }] }, t, later),
    ).toThrow(/midnight/);
  });
});
