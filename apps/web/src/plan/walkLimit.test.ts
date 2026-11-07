import { describe, expect, it } from "vitest";
import {
  DEFAULT_WALK_LIMIT_MIN,
  MAX_WALK_LIMIT_MIN,
  MIN_WALK_LIMIT_MIN,
  clampWalkLimit,
  walkLimitMeters,
} from "./walkLimit";

describe("walk limit", () => {
  it("the default is 15 minutes, inside the range of the slider", () => {
    expect(DEFAULT_WALK_LIMIT_MIN).toBe(15);
    expect(DEFAULT_WALK_LIMIT_MIN).toBeGreaterThanOrEqual(MIN_WALK_LIMIT_MIN);
    expect(DEFAULT_WALK_LIMIT_MIN).toBeLessThanOrEqual(MAX_WALK_LIMIT_MIN);
  });

  it("clamps and rounds the value", () => {
    expect(clampWalkLimit(2)).toBe(5);
    expect(clampWalkLimit(99)).toBe(20);
    expect(clampWalkLimit(12.4)).toBe(12);
    expect(clampWalkLimit(Number.NaN)).toBe(15);
  });

  it("converts minutes to rounded metres", () => {
    expect(walkLimitMeters(15)).toBe(1200);
    expect(walkLimitMeters(10)).toBe(800);
    expect(walkLimitMeters(7)).toBe(550);
  });
});
