import { describe, expect, it } from "vitest";
import { haversineM, HaversineProvider } from "./distance.js";

const rynok = { lat: 49.8419, lng: 24.0315 };
const opera = { lat: 49.844, lng: 24.026 };

describe("haversineM", () => {
  it("is 0 for the same point and symmetric", () => {
    expect(haversineM(rynok, rynok)).toBe(0);
    expect(haversineM(rynok, opera)).toBeCloseTo(haversineM(opera, rynok), 6);
  });

  it("matches known distances", () => {
    // One degree of latitude is about 111.2 km.
    expect(haversineM({ lat: 49, lng: 24 }, { lat: 50, lng: 24 })).toBeCloseTo(111_195, -2);
    // Rynok square -> Opera house is about 450-470 m in a straight line.
    const d = haversineM(rynok, opera);
    expect(d).toBeGreaterThan(440);
    expect(d).toBeLessThan(480);
  });
});

describe("HaversineProvider", () => {
  const provider = new HaversineProvider();

  it("walks at 80 m/min with a 1.3 detour factor", async () => {
    const minutes = (await provider.walkMatrix([rynok], [opera]))[0]![0]!;
    expect(minutes).toBeCloseTo((haversineM(rynok, opera) * 1.3) / 80, 6);
    expect(minutes).toBeGreaterThan(7); // OSRM gave about 8 minutes for the same pair
    expect(minutes).toBeLessThan(8.5);
  });

  it("returns a from x to matrix with zeros on the diagonal", async () => {
    const m = await provider.walkMatrix([rynok, opera], [rynok, opera]);
    expect(m).toHaveLength(2);
    expect(m[0]).toHaveLength(2);
    expect(m[0]![0]).toBe(0);
    expect(m[1]![1]).toBe(0);
    expect(m[0]![1]).toBeCloseTo(m[1]![0]!, 9);
  });

  it("drives faster than it walks", async () => {
    const walk = (await provider.walkMatrix([rynok], [opera]))[0]![0]!;
    const drive = (await provider.driveMatrix([rynok], [opera]))[0]![0]!;
    expect(drive).toBeLessThan(walk);
  });

  it("accepts custom speeds", async () => {
    const slow = new HaversineProvider({ walkMetersPerMin: 40 });
    const a = (await provider.walkMatrix([rynok], [opera]))[0]![0]!;
    const b = (await slow.walkMatrix([rynok], [opera]))[0]![0]!;
    expect(b).toBeCloseTo(a * 2, 6);
  });

  it("draws the route as a straight line through the points in [lng, lat] order", async () => {
    const route = await provider.walkRoute([rynok, opera, rynok]);
    expect(route.type).toBe("LineString");
    expect(route.coordinates).toEqual([
      [24.0315, 49.8419],
      [24.026, 49.844],
      [24.0315, 49.8419],
    ]);
  });
});
