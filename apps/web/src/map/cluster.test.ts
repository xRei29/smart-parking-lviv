import type { Geometry } from "geojson";
import { describe, expect, it } from "vitest";
import type { SiteFeature } from "../api";
import {
  averageOccupancyColor,
  clusterProperties,
  dominantZoneColor,
  representativePoint,
  toPointCollection,
  zoneKeyOf,
} from "./cluster";

describe("representativePoint", () => {
  it("returns a point as is", () => {
    expect(representativePoint({ type: "Point", coordinates: [24, 49.8] })).toEqual([24, 49.8]);
  });

  it("takes the middle vertex of a line", () => {
    const line: Geometry = {
      type: "LineString",
      coordinates: [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
    };
    expect(representativePoint(line)).toEqual([1, 1]);
  });

  it("uses the longest part of a multi-line site", () => {
    const multi: Geometry = {
      type: "MultiLineString",
      coordinates: [
        [
          [0, 0],
          [1, 1],
        ],
        [
          [10, 10],
          [11, 11],
          [12, 12],
          [13, 13],
          [14, 14],
        ],
      ],
    };
    expect(representativePoint(multi)).toEqual([12, 12]);
  });

  it("averages the outer ring of a polygon", () => {
    const polygon: Geometry = {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
        ],
      ],
    };
    expect(representativePoint(polygon)).toEqual([2, 2]);
  });
});

describe("toPointCollection", () => {
  it("keeps the properties and adds the zone key used for counting", () => {
    const site = {
      type: "Feature",
      id: 3,
      geometry: { type: "Point", coordinates: [24, 49.8] },
      properties: { id: 3, zone: "II", occupancy: 0.5 },
    } as unknown as SiteFeature;
    const free = {
      ...site,
      id: 4,
      properties: { id: 4, zone: null, occupancy: null },
    } as unknown as SiteFeature;
    const collection = toPointCollection([site, free]);
    expect(collection.features.map((f) => f.properties.zoneKey)).toEqual(["II", "free"]);
    expect(zoneKeyOf(null)).toBe("free");
    expect(collection.features[0]!.geometry.coordinates).toEqual([24, 49.8]);
  });
});

describe("cluster expressions", () => {
  it("counts sites per zone plus free, and sums occupancy", () => {
    const props = clusterProperties(["I", "II"]);
    expect(Object.keys(props).sort()).toEqual(["n_I", "n_II", "n_free", "occ_sum"]);
  });

  it("colors a cluster by the zone with the most sites", () => {
    const expr = dominantZoneColor([
      { code: "I", color: "#aaa" },
      { code: "II", color: "#bbb" },
    ]) as unknown as unknown[];
    expect(expr[0]).toBe("case");
    // 3 zones (I, II, free): 3 conditions + 3 colors + fallback
    expect(expr).toHaveLength(1 + 3 * 2 + 1);
    expect(expr[2]).toBe("#aaa");
    expect(expr[4]).toBe("#bbb");
  });

  it("averages occupancy by dividing the sum by the number of sites", () => {
    const expr = averageOccupancyColor as unknown as unknown[];
    expect(JSON.stringify(expr)).toContain('["/",["get","occ_sum"],["get","point_count"]]');
  });
});
