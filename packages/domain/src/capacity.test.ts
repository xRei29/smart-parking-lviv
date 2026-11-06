import { describe, expect, it } from "vitest";
import { candidateCount, capacityShare, computeCapacity } from "./capacity.js";

describe("computeCapacity", () => {
  it("fits floor(L / 5.5) cars with default geometry", () => {
    expect(computeCapacity(55)).toBe(10);
    expect(computeCapacity(54.9)).toBe(9);
    expect(computeCapacity(100)).toBe(18);
  });

  it("returns 0 for empty, negative or invalid lengths", () => {
    expect(computeCapacity(0)).toBe(0);
    expect(computeCapacity(-10)).toBe(0);
    expect(computeCapacity(Number.NaN)).toBe(0);
  });

  it("uses a custom geometry config", () => {
    expect(computeCapacity(60, { carLengthM: 5, gapM: 1, candidateStepM: 50 })).toBe(10);
  });
});

describe("candidateCount", () => {
  it("places a point about every 50 m", () => {
    expect(candidateCount(50)).toBe(1);
    expect(candidateCount(100)).toBe(2);
    expect(candidateCount(124)).toBe(2);
    expect(candidateCount(126)).toBe(3);
  });

  it("gives at least one point to a stretch that fits a car", () => {
    expect(candidateCount(6)).toBe(1);
  });

  it("gives nothing to a stretch shorter than one slot", () => {
    expect(candidateCount(5.4)).toBe(0);
    expect(candidateCount(0)).toBe(0);
  });
});

describe("capacityShare", () => {
  it("is step / 5.5 with default geometry", () => {
    expect(capacityShare(50)).toBeCloseTo(9.0909, 3);
    expect(capacityShare(5.5)).toBe(1);
  });
});
