import { describe, expect, it } from "vitest";
import { bboxParam, padBbox, requestBbox, snapBbox } from "./bbox";

const view = { west: 24.0, south: 49.8, east: 24.1, north: 49.9 };

describe("bbox helpers", () => {
  it("pads by a share of the size on every side", () => {
    const p = padBbox(view, 0.25);
    expect(p.west).toBeCloseTo(23.975);
    expect(p.east).toBeCloseTo(24.125);
    expect(p.south).toBeCloseTo(49.775);
    expect(p.north).toBeCloseTo(49.925);
  });

  it("snaps outward to the grid so nearby views share one request", () => {
    const s = snapBbox({ west: 24.0049, south: 49.8049, east: 24.0951, north: 49.8951 });
    expect(s).toEqual({ west: 24, south: 49.8, east: 24.1, north: 49.9 });
    expect(snapBbox({ west: 24.0051, south: 49.8051, east: 24.0949, north: 49.8949 }).west).toBe(
      24,
    );
  });

  it("clamps to valid coordinates", () => {
    const s = snapBbox({ west: -181, south: -91, east: 181, north: 91 });
    expect(s).toEqual({ west: -180, south: -90, east: 180, north: 90 });
  });

  it("formats the API parameter as minLon,minLat,maxLon,maxLat", () => {
    expect(bboxParam(view)).toBe("24.000,49.800,24.100,49.900");
  });

  it("gives the same parameter for tiny pans", () => {
    const a = requestBbox(view);
    const b = requestBbox({ ...view, west: view.west + 0.0004, east: view.east + 0.0004 });
    expect(a).toBe(b);
    expect(a.split(",")).toHaveLength(4);
  });
});
