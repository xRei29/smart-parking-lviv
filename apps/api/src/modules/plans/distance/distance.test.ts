import { HaversineProvider, type DistanceProvider } from "@smart-parking/domain";
import { describe, expect, it } from "vitest";
import { FallbackDistanceProvider } from "./fallback.js";
import { OsrmProvider } from "./osrm.js";
import { encodePolyline } from "./polyline.js";

const rynok = { lat: 49.8419, lng: 24.0315 };
const opera = { lat: 49.844, lng: 24.026 };

describe("encodePolyline", () => {
  it("matches the well-known Google example", () => {
    const encoded = encodePolyline([
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]);
    expect(encoded).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
  });

  it("is empty for no points and short for many", () => {
    expect(encodePolyline([])).toBe("");
    const many = Array.from({ length: 405 }, (_, i) => ({
      lat: 49.8 + i * 0.0001,
      lng: 24 + i * 0.0001,
    }));
    // Plain "lng,lat;" would be ~8 KB; the polyline stays far below the OSRM request limit.
    expect(encodePolyline(many).length).toBeLessThan(2500);
  });
});

/** Fake fetch: records URLs and answers with a prepared JSON body. */
function fakeFetch(body: unknown, init: { status?: number } = {}) {
  const urls: string[] = [];
  const impl = (async (url: string | URL) => {
    urls.push(String(url));
    return new Response(JSON.stringify(body), { status: init.status ?? 200 });
  }) as unknown as typeof fetch;
  return { impl, urls };
}

const options = { footUrl: "http://foot", carUrl: "http://car" };

describe("OsrmProvider", () => {
  it("asks the foot server for a table and converts seconds to minutes", async () => {
    const { impl, urls } = fakeFetch({
      code: "Ok",
      durations: [
        [0, 600],
        [null, 120],
      ],
    });
    const osrm = new OsrmProvider({ ...options, fetchImpl: impl });
    const m = await osrm.walkMatrix([rynok, opera], [rynok, opera]);
    expect(m).toEqual([
      [0, 10],
      [Infinity, 2],
    ]);
    expect(urls[0]).toContain("http://foot/table/v1/foot/polyline(");
    expect(decodeURIComponent(urls[0]!)).toContain("sources=0;1&destinations=2;3");
  });

  it("uses the car server and the driving profile for driveMatrix", async () => {
    const { impl, urls } = fakeFetch({ code: "Ok", durations: [[90]] });
    const osrm = new OsrmProvider({ ...options, fetchImpl: impl });
    expect(await osrm.driveMatrix([rynok], [opera])).toEqual([[1.5]]);
    expect(urls[0]).toContain("http://car/table/v1/driving/");
  });

  it("returns the route geometry", async () => {
    const line = {
      type: "LineString",
      coordinates: [
        [24.03, 49.84],
        [24.02, 49.85],
      ],
    };
    const { impl, urls } = fakeFetch({ code: "Ok", routes: [{ geometry: line }] });
    const osrm = new OsrmProvider({ ...options, fetchImpl: impl });
    expect(await osrm.walkRoute([rynok, opera])).toEqual(line);
    expect(urls[0]).toContain("/route/v1/foot/");
    expect(urls[0]).toContain("geometries=geojson");
  });

  it("throws on an OSRM error code or an HTTP error", async () => {
    const bad = new OsrmProvider({
      ...options,
      fetchImpl: fakeFetch({ code: "InvalidQuery" }).impl,
    });
    await expect(bad.walkMatrix([rynok], [opera])).rejects.toThrow(/InvalidQuery/);
    const http = new OsrmProvider({ ...options, fetchImpl: fakeFetch({}, { status: 500 }).impl });
    await expect(http.walkMatrix([rynok], [opera])).rejects.toThrow(/500/);
  });

  it("does not call OSRM again during the cooldown after a failure", async () => {
    let time = 0;
    let calls = 0;
    const failing = (async () => {
      calls++;
      throw new Error("connection refused");
    }) as unknown as typeof fetch;
    const osrm = new OsrmProvider({
      ...options,
      fetchImpl: failing,
      cooldownMs: 1000,
      now: () => time,
    });
    await expect(osrm.walkMatrix([rynok], [opera])).rejects.toThrow("connection refused");
    await expect(osrm.walkMatrix([rynok], [opera])).rejects.toThrow(/temporarily/);
    expect(calls).toBe(1);
    time = 1500; // cooldown is over: it tries again
    await expect(osrm.walkMatrix([rynok], [opera])).rejects.toThrow("connection refused");
    expect(calls).toBe(2);
  });

  it("returns an empty matrix for empty input without calling OSRM", async () => {
    const { impl, urls } = fakeFetch({ code: "Ok" });
    const osrm = new OsrmProvider({ ...options, fetchImpl: impl });
    expect(await osrm.walkMatrix([], [opera])).toEqual([]);
    expect(urls).toHaveLength(0);
  });
});

describe("FallbackDistanceProvider", () => {
  const broken: DistanceProvider = {
    walkMatrix: async () => {
      throw new Error("down");
    },
    driveMatrix: async () => {
      throw new Error("down");
    },
    walkRoute: async () => {
      throw new Error("down");
    },
  };

  it("uses the primary and stays not degraded while it works", async () => {
    const primary: DistanceProvider = {
      walkMatrix: async () => [[7]],
      driveMatrix: async () => [[1]],
      walkRoute: async () => ({ type: "LineString", coordinates: [] }),
    };
    const provider = new FallbackDistanceProvider(primary, new HaversineProvider());
    expect(await provider.walkMatrix([rynok], [opera])).toEqual([[7]]);
    expect(provider.degraded).toBe(false);
  });

  it("switches to Haversine, marks the request as degraded and still answers", async () => {
    const provider = new FallbackDistanceProvider(broken, new HaversineProvider());
    const m = await provider.walkMatrix([rynok], [opera]);
    expect(m[0]![0]).toBeGreaterThan(7);
    expect(provider.degraded).toBe(true);
    expect((await provider.walkRoute([rynok, opera])).coordinates).toHaveLength(2);
    expect((await provider.driveMatrix([rynok], [opera]))[0]![0]).toBeGreaterThan(0);
  });

  it("keeps the degraded flag per instance", async () => {
    const first = new FallbackDistanceProvider(broken, new HaversineProvider());
    await first.walkMatrix([rynok], [opera]);
    const second = new FallbackDistanceProvider(broken, new HaversineProvider());
    expect(second.degraded).toBe(false);
  });
});
