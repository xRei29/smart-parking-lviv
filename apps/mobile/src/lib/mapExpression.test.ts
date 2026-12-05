import { colorExpression, hasOccupancy } from "@smart-parking/shared";
import { describe, expect, it } from "vitest";
import { withoutNulls } from "./mapExpression";

const hasNull = (value: unknown): boolean =>
  value === null || (Array.isArray(value) && value.some(hasNull));

describe("withoutNulls", () => {
  it("writes a check for 'no value' without null", () => {
    expect(withoutNulls(hasOccupancy)).toEqual(["!=", ["typeof", ["get", "occupancy"]], "null"]);
  });

  it("leaves no null in the occupancy colors of both themes", () => {
    for (const theme of ["light", "dark"] as const) {
      expect(hasNull(withoutNulls(colorExpression("occupancy", theme)))).toBe(false);
    }
  });

  it("does not change an expression without null", () => {
    const zone = colorExpression("zone");
    expect(withoutNulls(zone)).toEqual(zone);
  });
});
