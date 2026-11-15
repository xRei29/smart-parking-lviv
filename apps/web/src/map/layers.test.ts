import { describe, expect, it } from "vitest";
import {
  colorExpression,
  FREE_COLOR,
  isSelected,
  lineWidth,
  MAP_COLORS,
  mapColors,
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

describe("colors of the map for each theme", () => {
  it("both themes define every color", () => {
    expect(Object.keys(MAP_COLORS.dark).sort()).toEqual(Object.keys(MAP_COLORS.light).sort());
    for (const theme of ["light", "dark"] as const) {
      for (const [name, value] of Object.entries(mapColors(theme))) {
        expect(value, `${theme}.${name}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it("the halo of lines and labels is the color of the map under them", () => {
    // light map: white halo; dark map: dark halo (a white line on a dark map would glare)
    expect(MAP_COLORS.light.casing).toBe("#ffffff");
    expect(MAP_COLORS.dark.casing).not.toBe("#ffffff");
    expect(MAP_COLORS.dark.labelHalo).toBe(MAP_COLORS.dark.casing);
  });

  it("the light theme keeps the original colors", () => {
    expect(MAP_COLORS.light.free).toBe(FREE_COLOR);
  });

  it("the expressions of a theme are built once and use that theme's grey", () => {
    expect(colorExpression("zone", "dark")).toBe(colorExpression("zone", "dark"));
    expect(colorExpression("zone", "dark")).not.toBe(colorExpression("zone", "light"));
    expect(colorExpression("zone")).toBe(siteColor); // light by default
    expect(JSON.stringify(colorExpression("zone", "dark"))).toContain(MAP_COLORS.dark.free);
    expect(JSON.stringify(colorExpression("occupancy", "dark"))).toContain(MAP_COLORS.dark.noData);
  });
});
