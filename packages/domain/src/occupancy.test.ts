import { describe, expect, it } from "vitest";
import { DAY_TYPES, occupancyForDay, occupancyProfile } from "./occupancy.js";

describe("occupancyForDay", () => {
  it("returns 24 values in 0..1", () => {
    for (const zone of ["I", "II", "III", "IV", "V", "T", null]) {
      for (const dayType of DAY_TYPES) {
        const values = occupancyForDay("real:B1000", zone, dayType);
        expect(values).toHaveLength(24);
        for (const v of values) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("is deterministic for the same site and differs between sites", () => {
    const a = occupancyForDay("real:B1000", "I", "weekday");
    expect(occupancyForDay("real:B1000", "I", "weekday")).toEqual(a);
    expect(occupancyForDay("real:B1001", "I", "weekday")).not.toEqual(a);
  });

  it("is busier in the city center than in the outer zone at noon on a weekday", () => {
    const average = (zone: string): number => {
      const sites = Array.from({ length: 50 }, (_, i) => `site-${i}`);
      return sites.reduce((s, key) => s + occupancyForDay(key, zone, "weekday")[12]!, 0) / 50;
    };
    expect(average("I")).toBeGreaterThan(average("IV") + 0.2);
  });

  it("is quiet at night and busy during the day", () => {
    const values = occupancyForDay("real:B1000", "II", "weekday");
    expect(values[3]!).toBeLessThan(0.3);
    expect(values[12]!).toBeGreaterThan(0.6);
  });

  it("is lower on Sunday and holidays than on a weekday", () => {
    const sum = (v: number[]): number => v.reduce((a, b) => a + b, 0);
    const profile = occupancyProfile("real:B1000", "I");
    expect(sum(profile.sunday_holiday)).toBeLessThan(sum(profile.saturday));
    expect(sum(profile.saturday)).toBeLessThan(sum(profile.weekday));
  });
});
