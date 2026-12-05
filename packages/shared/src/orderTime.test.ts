import { describe, expect, it } from "vitest";
import { clampDuration, untilEndOfDay } from "./orderTime";

describe("clampDuration", () => {
  it("keeps the time between 30 minutes and 12 hours", () => {
    expect(clampDuration(0)).toBe(30);
    expect(clampDuration(90)).toBe(90);
    expect(clampDuration(10_000)).toBe(720);
  });
  it("respects a shorter site limit", () => {
    expect(clampDuration(240, 120)).toBe(120);
  });
});

describe("untilEndOfDay", () => {
  it("counts to 23:59 and rounds up to half an hour", () => {
    expect(untilEndOfDay(new Date(2026, 11, 1, 14, 0))).toEqual({ minutes: 600, whole: true });
    expect(untilEndOfDay(new Date(2026, 11, 1, 20, 10))).toEqual({ minutes: 240, whole: true });
  });
  it("stops at 12 hours in the morning and says the day is not covered", () => {
    expect(untilEndOfDay(new Date(2026, 11, 1, 7, 0))).toEqual({ minutes: 720, whole: false });
  });
  it("is at least 30 minutes late in the evening", () => {
    expect(untilEndOfDay(new Date(2026, 11, 1, 23, 50))).toEqual({ minutes: 30, whole: true });
  });
  it("respects a shorter site limit", () => {
    expect(untilEndOfDay(new Date(2026, 11, 1, 14, 0), 180)).toEqual({
      minutes: 180,
      whole: false,
    });
  });
});
