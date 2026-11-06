import { describe, expect, it } from "vitest";
import type { PolygonXY, XY } from "@smart-parking/zones/geo";
import { dedupe, isNearReal, type Candidate } from "./osm-sites.js";

function square(x: number, y: number, size: number): PolygonXY {
  return [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ];
}

function polygonCandidate(id: string, x: number, y: number, size: number, priority = 0): Candidate {
  const polygon = square(x, y, size);
  const samples: XY[] = [...polygon[0]!.slice(0, 4), [x + size / 2, y + size / 2]];
  return { id, priority, polygons: [polygon], samples };
}

describe("dedupe", () => {
  it("drops a polygon that sits mostly inside a higher-priority polygon", () => {
    const big = polygonCandidate("big", 0, 0, 100, 5);
    const small = polygonCandidate("small", 10, 10, 20, 1);
    const { kept, dropped } = dedupe([small, big]);
    expect(kept.map((c) => c.id)).toEqual(["big"]);
    expect(dropped.map((c) => c.id)).toEqual(["small"]);
  });

  it("keeps two polygons that do not overlap", () => {
    const a = polygonCandidate("a", 0, 0, 20);
    const b = polygonCandidate("b", 200, 0, 20);
    expect(dedupe([a, b]).kept).toHaveLength(2);
  });

  it("prefers the candidate with the higher priority regardless of input order", () => {
    const tagged = polygonCandidate("tagged", 0, 0, 50, 10);
    const same = polygonCandidate("same", 0, 0, 50, 1);
    expect(dedupe([same, tagged]).kept.map((c) => c.id)).toEqual(["tagged"]);
  });

  it("drops a point inside a polygon or very close to another point", () => {
    const lot = polygonCandidate("lot", 0, 0, 100, 5);
    const inside: Candidate = { id: "p1", priority: 0, point: [50, 50], samples: [[50, 50]] };
    const outside: Candidate = { id: "p2", priority: 0, point: [500, 500], samples: [[500, 500]] };
    const near: Candidate = { id: "p3", priority: 0, point: [505, 500], samples: [[505, 500]] };
    const { kept } = dedupe([lot, inside, outside, near]);
    expect(kept.map((c) => c.id).sort()).toEqual(["lot", "p2"]);
  });

  it("drops a street way next to curbside parking mapped as an object", () => {
    const curb = { ...polygonCandidate("curb", 0, 0, 10, 5), curbside: true };
    const way: Candidate = {
      id: "way",
      priority: 0,
      streetWay: true,
      line: [
        [0, 12],
        [30, 12],
      ],
      samples: [
        [0, 12],
        [15, 12],
        [30, 12],
      ],
    };
    const far: Candidate = {
      id: "far",
      priority: 0,
      streetWay: true,
      line: [
        [0, 300],
        [30, 300],
      ],
      samples: [
        [0, 300],
        [15, 300],
        [30, 300],
      ],
    };
    expect(
      dedupe([curb, way, far])
        .kept.map((c) => c.id)
        .sort(),
    ).toEqual(["curb", "far"]);
  });
});

describe("isNearReal", () => {
  const real = {
    lines: [
      [
        [0, 0],
        [100, 0],
      ] as XY[],
    ],
    points: [[500, 500] as XY],
  };

  it("is true when a sample is within the radius of an official line", () => {
    expect(isNearReal([[50, 60]], real, 100)).toBe(true);
  });

  it("is false when every sample is farther than the radius", () => {
    expect(isNearReal([[50, 150]], real, 100)).toBe(false);
  });

  it("also checks official point lots", () => {
    expect(isNearReal([[550, 500]], real, 100)).toBe(true);
    expect(isNearReal([[700, 500]], real, 100)).toBe(false);
  });

  it("uses a strict radius", () => {
    expect(isNearReal([[50, 100]], real, 100)).toBe(false);
  });
});
