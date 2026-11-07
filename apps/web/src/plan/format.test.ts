import { describe, expect, it } from "vitest";
import "../i18n";
import type { Plan } from "../api";
import { averageOccupancyPercent, formatDuration, formatUah, planSummary } from "./format";

const group = (occupancy: number) => ({ occupancy }) as unknown as Plan["groups"][number];

const plan = (over: Partial<Plan> = {}): Plan => ({
  label: "balanced",
  totalCostUah: 80,
  feeUah: 60,
  walkMinTotal: 7,
  driveMinTotal: 0,
  groups: [group(0.72)],
  ...over,
});

describe("formatting", () => {
  it("formats minutes and hours", () => {
    expect(formatDuration(45)).toBe("45 хв");
    expect(formatDuration(90)).toBe("1 год 30 хв");
    expect(formatDuration(120)).toBe("2 год");
    expect(formatDuration(0.4)).toBe("0 хв");
  });

  it("formats money with a decimal comma and no pointless digits", () => {
    expect(formatUah(60)).toBe("60 грн");
    expect(formatUah(12.5)).toBe("12,5 грн");
    expect(formatUah(0)).toBe("0 грн");
    expect(formatUah(123.4)).toBe("123 грн");
  });

  it("summarizes a plan in the words of the spec", () => {
    expect(planSummary(plan())).toBe("7 хв пішки, 60 грн, завантаженість 72%");
  });

  it("averages occupancy over the groups", () => {
    expect(averageOccupancyPercent(plan({ groups: [group(0.5), group(0.9)] }))).toBe(70);
    expect(averageOccupancyPercent(plan({ groups: [] }))).toBe(0);
  });
});
