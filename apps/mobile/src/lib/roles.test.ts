import { describe, expect, it } from "vitest";
import { homeFor } from "./roles";

describe("homeFor", () => {
  it("sends every role to its own part of the app", () => {
    expect(homeFor("driver")).toBe("/(tabs)");
    expect(homeFor("inspector")).toBe("/(inspector)");
    expect(homeFor("admin")).toBe("/staff-site");
  });
});
