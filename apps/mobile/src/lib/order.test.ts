import { describe, expect, it } from "vitest";
import { clampDuration, formatCountdown, usedShare } from "./order";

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

describe("formatCountdown", () => {
  it("formats hours, minutes and seconds", () => {
    expect(formatCountdown(7_196_000)).toBe("01:59:56");
    expect(formatCountdown(59_000)).toBe("00:00:59");
  });
  it("never goes below zero", () => {
    expect(formatCountdown(-5000)).toBe("00:00:00");
  });
});

describe("usedShare", () => {
  it("is 0 at the start, 0.5 in the middle and 1 at or after the end", () => {
    expect(usedShare(0, 100, 0)).toBe(0);
    expect(usedShare(0, 100, 50)).toBe(0.5);
    expect(usedShare(0, 100, 500)).toBe(1);
  });
  it("is 1 for an empty span", () => {
    expect(usedShare(10, 10, 10)).toBe(1);
  });
});
