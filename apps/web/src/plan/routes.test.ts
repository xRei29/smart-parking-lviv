import { describe, expect, it } from "vitest";
import type { Plan, PlanGroup } from "../api";
import { groupColor, planBounds, routeCollection } from "./routes";

const group = (lat: number, lng: number, withLine: boolean): PlanGroup =>
  ({
    parking: { lat, lng },
    walkGeometry: withLine
      ? {
          type: "LineString",
          coordinates: [
            [lng, lat],
            [lng + 0.001, lat],
          ],
        }
      : null,
  }) as unknown as PlanGroup;

const plan = (groups: PlanGroup[]): Plan => ({
  label: "balanced",
  totalCostUah: 0,
  feeUah: 0,
  walkMinTotal: 0,
  driveMinTotal: 0,
  groups,
});

describe("routeCollection", () => {
  it("makes one colored line per group and skips groups without geometry", () => {
    const fc = routeCollection(plan([group(49.84, 24.03, true), group(49.8, 24.05, false)]));
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]!.properties).toEqual({ color: groupColor(0), group: 0 });
  });

  it("is empty without a plan", () => {
    expect(routeCollection(null).features).toEqual([]);
  });

  it("gives neighbouring groups different colors", () => {
    expect(groupColor(0)).not.toBe(groupColor(1));
  });
});

describe("planBounds", () => {
  it("covers the stops and the parkings", () => {
    const b = planBounds([{ lat: 49.84, lng: 24.03 }], plan([group(49.8, 24.06, true)]));
    expect(b).toEqual({ west: 24.03, south: 49.8, east: 24.06, north: 49.84 });
  });

  it("is null when there is nothing to show", () => {
    expect(planBounds([], null)).toBeNull();
  });
});

describe("route colors for each theme", () => {
  it("the dark palette is different, and neighbouring groups differ in both", () => {
    for (const theme of ["light", "dark"] as const) {
      expect(groupColor(0, theme), theme).not.toBe(groupColor(1, theme));
    }
    expect(groupColor(0, "dark")).not.toBe(groupColor(0, "light"));
  });

  it("colors repeat after five groups", () => {
    expect(groupColor(5, "dark")).toBe(groupColor(0, "dark"));
  });

  it("the route lines take the color of the theme", () => {
    const fc = routeCollection(plan([group(49.84, 24.03, true)]), "dark");
    expect(fc.features[0]!.properties).toEqual({ color: groupColor(0, "dark"), group: 0 });
  });
});
