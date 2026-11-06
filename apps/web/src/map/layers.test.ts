import { describe, expect, it } from "vitest";
import {
  colorExpression,
  FREE_COLOR,
  isSelected,
  lineWidth,
  OCCUPANCY_STOPS,
  occupancyColor,
  siteColor,
} from "./layers";

describe("layer expressions", () => {
  it("falls back to the grey free-parking color when a site has no zone color", () => {
    expect(siteColor).toEqual(["coalesce", ["get", "color"], FREE_COLOR]);
  });

  it("scales line width by zoom stops", () => {
    const wide = lineWidth(2) as unknown as (string | number | string[])[];
    const thin = lineWidth(1) as unknown as (string | number | string[])[];
    expect(wide[4]).toBe(2 * (thin[4] as number));
    expect(wide.slice(0, 3)).toEqual(["interpolate", ["linear"], ["zoom"]]);
  });
});

describe("occupancy color", () => {
  it("uses a green-yellow-red scale and grey when there is no data", () => {
    const expr = occupancyColor as unknown as unknown[];
    expect(expr[0]).toBe("case");
    expect(expr[2]).toBe("#9ca3af");
    const interpolate = expr[3] as unknown[];
    expect(interpolate.slice(0, 2)).toEqual(["interpolate", ["linear"]]);
    expect(OCCUPANCY_STOPS.map(([at]) => at)).toEqual([0, 0.5, 1]);
    expect(OCCUPANCY_STOPS[0]![1]).toBe("#22c55e");
    expect(OCCUPANCY_STOPS[2]![1]).toBe("#dc2626");
  });

  it("switches expression with the color mode", () => {
    expect(colorExpression("zone")).toBe(siteColor);
    expect(colorExpression("occupancy")).toBe(occupancyColor);
  });

  it("selects by id and matches nothing when no site is selected", () => {
    expect(isSelected(7)).toEqual(["==", ["get", "id"], 7]);
    expect(isSelected(null)).toEqual(["==", ["get", "id"], -1]);
  });
});
