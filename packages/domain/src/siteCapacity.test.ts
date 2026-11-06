import { describe, expect, it } from "vitest";
import {
  areaCapacity,
  resolveCapacity,
  resolveDisabledCapacity,
  streetCapacity,
} from "./siteCapacity.js";

describe("streetCapacity", () => {
  it("is floor(L / 5.5) per side", () => {
    expect(streetCapacity(55, 1)).toBe(10);
    expect(streetCapacity(55, 2)).toBe(20);
    expect(streetCapacity(60, 1)).toBe(10);
  });

  it("is at least 2", () => {
    expect(streetCapacity(3, 1)).toBe(2);
    expect(streetCapacity(0, 2)).toBe(2);
  });
});

describe("areaCapacity", () => {
  it("is area / 25, at least 2", () => {
    expect(areaCapacity(1000)).toBe(40);
    expect(areaCapacity(24)).toBe(2);
    expect(areaCapacity(0)).toBe(2);
  });
});

describe("resolveCapacity", () => {
  it("prefers the tagged value", () => {
    expect(resolveCapacity(30, 10)).toEqual({ capacity: 30, quality: "tagged" });
  });

  it("falls back to the estimate", () => {
    expect(resolveCapacity(null, 10)).toEqual({ capacity: 10, quality: "estimated" });
    expect(resolveCapacity(0, 10)).toEqual({ capacity: 10, quality: "estimated" });
  });
});

describe("resolveDisabledCapacity", () => {
  it("uses the tag when present, capped by capacity", () => {
    expect(resolveDisabledCapacity(40, 3)).toEqual({ capacityDisabled: 3, source: "osm" });
    expect(resolveDisabledCapacity(2, 5)).toEqual({ capacityDisabled: 2, source: "osm" });
  });

  it("models 12% rounded when there is no tag", () => {
    expect(resolveDisabledCapacity(100, null)).toEqual({
      capacityDisabled: 12,
      source: "modelled",
    });
    expect(resolveDisabledCapacity(10, null)).toEqual({ capacityDisabled: 1, source: "modelled" });
    expect(resolveDisabledCapacity(2, null)).toEqual({ capacityDisabled: 0, source: "modelled" });
  });
});
