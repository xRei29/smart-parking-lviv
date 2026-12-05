import { describe, expect, it } from "vitest";
import { capacityNoteKey, occupancyLevelKey, siteTitle } from "./siteInfo";

describe("site info", () => {
  it("names the load level in words", () => {
    expect(occupancyLevelKey(null)).toBeNull();
    expect(occupancyLevelKey(0.1)).toBe("site.levelFree");
    expect(occupancyLevelKey(0.5)).toBe("site.levelBusy");
    expect(occupancyLevelKey(0.9)).toBe("site.levelFull");
  });

  it("shows the address only when it differs from the name", () => {
    expect(siteTitle({ name: "A", address: "A" })).toEqual({ title: "A", subtitle: null });
    expect(siteTitle({ name: "A", address: "B" })).toEqual({ title: "A", subtitle: "B" });
  });
  it("says where the number of places comes from", () => {
    expect(capacityNoteKey("official")).toBe("site.capacityOfficial");
    expect(capacityNoteKey("tagged")).toBe("site.capacityTagged");
    expect(capacityNoteKey("estimated")).toBe("site.capacityEstimated");
  });
});
