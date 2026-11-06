import { describe, expect, it } from "vitest";
import { FREE_COLOR, lineWidth, siteColor } from "./layers";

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
