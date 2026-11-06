import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { createSitesRepo, type SiteRow, type SitesRepo, type ZoneRow } from "./repo.js";
import { createSitesService } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

const paidWindows = [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }];

function site(overrides: Partial<SiteRow> = {}): SiteRow {
  return {
    id: "7",
    code: "real:B1000",
    source: "real",
    name: "пл. Осмомисла",
    address: "пл. Осмомисла",
    sector: "1",
    kind: "street",
    capacity: 6,
    capacityDisabled: 1,
    sourceDisabled: "official",
    quality: "official",
    evPlaces: 0,
    scheduleText: "Щоденно 08:00–20:00",
    fee: null,
    zone: "I",
    zoneName: "I зона",
    zoneColor: "#E87D0D",
    rateUahPerHour: 45,
    paidWindows,
    occupancy: 0.87654,
    geometry: { type: "Point", coordinates: [24.03, 49.84] },
    disabledGeo: [],
    ...overrides,
  };
}

/** Fake repository that records what the service asked for. */
function fakeRepo(rows: SiteRow[], holidays: string[] = []) {
  const calls: { dayType: string; hour: number; bbox: unknown }[] = [];
  const repo: SitesRepo = {
    holidays: async () => holidays,
    list: async ({ bbox, dayType, hour }) => {
      calls.push({ dayType, hour, bbox });
      return { rows, total: rows.length };
    },
    get: async (id) => rows.find((r) => Number(r.id) === id) ?? null,
    zones: async (): Promise<ZoneRow[]> => [
      {
        code: "I",
        name: "I зона",
        shortName: "Зона B1",
        color: "#E87D0D",
        rateUahPerHour: 45,
        billingStepMin: 15,
        paidWindows,
        sites: 4,
        capacity: 70,
      },
    ],
  };
  return { repo, calls };
}

async function appWith(repo: SitesRepo, now: string) {
  return buildApp({
    corsOrigins: [],
    checkDb: async () => {},
    sites: createSitesService(repo, () => new Date(now)),
  });
}

describe("GET /sites (fake repository)", () => {
  it("returns a GeoJSON FeatureCollection with zone, tariff and rounded occupancy", async () => {
    const { repo } = fakeRepo([site()]);
    const app = await appWith(repo, "2026-11-09T08:00:00Z"); // Monday 10:00 Kyiv
    const response = await app.inject({ method: "GET", url: "/sites" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.type).toBe("FeatureCollection");
    expect(body.features[0].properties).toMatchObject({
      id: 7,
      code: "real:B1000",
      zone: "I",
      rateUahPerHour: 45,
      paidNow: true,
      capacity: 6,
      capacityDisabled: 1,
      sourceDisabled: "official",
      occupancy: 0.877,
    });
    expect(body.meta).toMatchObject({ count: 1, truncated: false, occupancyIsDemo: true });
  });

  it("reads occupancy for the Kyiv hour and day type, treating holidays like Sunday", async () => {
    const { repo, calls } = fakeRepo([site()], ["2026-11-09"]);
    const app = await appWith(repo, "2026-11-09T08:00:00Z");
    await app.inject({ method: "GET", url: "/sites" });
    expect(calls[0]).toMatchObject({ dayType: "sunday_holiday", hour: 10 });
  });

  it("marks parking as not paid at night and on holidays", async () => {
    const night = await appWith(fakeRepo([site()]).repo, "2026-11-09T21:00:00Z"); // 23:00 Kyiv
    const nightBody = (await night.inject({ method: "GET", url: "/sites" })).json();
    expect(nightBody.features[0].properties.paidNow).toBe(false);

    const holiday = await appWith(fakeRepo([site()], ["2026-11-09"]).repo, "2026-11-09T08:00:00Z");
    const holidayBody = (await holiday.inject({ method: "GET", url: "/sites" })).json();
    expect(holidayBody.features[0].properties.paidNow).toBe(false);
  });

  it("free parking has no zone, tariff or paid time", async () => {
    const free = site({
      zone: null,
      zoneName: null,
      zoneColor: null,
      rateUahPerHour: null,
      paidWindows: null,
    });
    const app = await appWith(fakeRepo([free]).repo, "2026-11-09T08:00:00Z");
    const body = (await app.inject({ method: "GET", url: "/sites" })).json();
    expect(body.features[0].properties).toMatchObject({
      zone: null,
      rateUahPerHour: null,
      paidNow: false,
    });
  });

  it("passes a parsed bbox to the repository", async () => {
    const { repo, calls } = fakeRepo([site()]);
    const app = await appWith(repo, "2026-11-09T08:00:00Z");
    await app.inject({ method: "GET", url: "/sites?bbox=24.0,49.8,24.1,49.9" });
    expect(calls[0]!.bbox).toEqual({ minLon: 24, minLat: 49.8, maxLon: 24.1, maxLat: 49.9 });
  });

  it.each([
    "bbox=1,2,3",
    "bbox=a,b,c,d",
    "bbox=24.1,49.8,24.0,49.9",
    "limit=0",
    "limit=99999",
    "geometry=weird",
  ])("rejects invalid query %s with the standard error body", async (query) => {
    const app = await appWith(fakeRepo([site()]).repo, "2026-11-09T08:00:00Z");
    const response = await app.inject({ method: "GET", url: `/sites?${query}` });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_request", message: expect.any(String) });
    expect(response.json()).toHaveProperty("details");
  });
});

describe("GET /sites/:id and /zones (fake repository)", () => {
  it("returns one site with details", async () => {
    const app = await appWith(fakeRepo([site()]).repo, "2026-11-09T08:00:00Z");
    const response = await app.inject({ method: "GET", url: "/sites/7" });
    expect(response.statusCode).toBe(200);
    expect(response.json().properties).toMatchObject({ id: 7, sector: "1", paidWindows });
  });

  it("returns 404 in the standard format for an unknown site and an unknown route", async () => {
    const app = await appWith(fakeRepo([site()]).repo, "2026-11-09T08:00:00Z");
    const missing = await app.inject({ method: "GET", url: "/sites/999" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      code: "not_found",
      message: "Майданчик не знайдено",
      details: null,
    });
    const route = await app.inject({ method: "GET", url: "/nope" });
    expect(route.statusCode).toBe(404);
    expect(route.json().code).toBe("not_found");
  });

  it("rejects a non-numeric id", async () => {
    const app = await appWith(fakeRepo([site()]).repo, "2026-11-09T08:00:00Z");
    const response = await app.inject({ method: "GET", url: "/sites/abc" });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe("invalid_request");
  });

  it("lists tariff zones", async () => {
    const app = await appWith(fakeRepo([]).repo, "2026-11-09T08:00:00Z");
    const body = (await app.inject({ method: "GET", url: "/zones" })).json();
    expect(body.zones[0]).toMatchObject({ code: "I", rateUahPerHour: 45, sites: 4 });
  });
});

// Integration tests against the seeded PostGIS database (pnpm db:migrate && pnpm db:seed).
describe.skipIf(!process.env["DATABASE_URL"])("sites API (needs the seeded database)", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  // Fixed "now": Monday 10:00 in Lviv, so occupancy and paidNow are predictable.
  const build = () =>
    buildApp({
      corsOrigins: [],
      checkDb: async () => {},
      sites: createSitesService(createSitesRepo(db), () => new Date("2026-11-09T08:00:00Z")),
    });

  it("returns the zones I-V and tourist with tariffs", async () => {
    const app = await build();
    const body = (await app.inject({ method: "GET", url: "/zones" })).json();
    expect(body.zones.map((z: ZoneRow) => z.code)).toEqual(["I", "II", "III", "IV", "V", "T"]);
    expect(body.zones.map((z: ZoneRow) => z.rateUahPerHour)).toEqual([45, 35, 30, 20, 55, 100]);
  });

  it("finds official lots of zone I in the city center by bbox", async () => {
    const app = await build();
    const response = await app.inject({
      method: "GET",
      url: "/sites?bbox=24.020,49.835,24.045,49.850",
    });
    expect(response.statusCode).toBe(200);
    const features = response.json().features as { properties: Record<string, unknown> }[];
    expect(features.length).toBeGreaterThan(5);
    const zoneI = features.filter((f) => f.properties["zone"] === "I");
    expect(zoneI.length).toBeGreaterThan(0);
    for (const f of zoneI) {
      expect(f.properties).toMatchObject({ rateUahPerHour: 45, source: "real", paidNow: true });
      expect(f.properties["occupancy"]).toBeGreaterThan(0.5); // busy at 10:00 on a weekday
    }
  });

  it("returns only centroids when asked, and respects the limit", async () => {
    const app = await build();
    const body = (
      await app.inject({ method: "GET", url: "/sites?geometry=centroid&limit=10" })
    ).json();
    expect(body.features).toHaveLength(10);
    expect(body.meta.truncated).toBe(true);
    for (const f of body.features) expect(f.geometry.type).toBe("Point");
  });

  it("returns a site by id, with the disabled-places coordinates", async () => {
    const app = await build();
    const list = (await app.inject({ method: "GET", url: "/sites?limit=1" })).json();
    const id = list.features[0].id as number;
    const response = await app.inject({ method: "GET", url: `/sites/${id}` });
    expect(response.statusCode).toBe(200);
    expect(response.json().properties).toHaveProperty("disabledGeo");
    expect((await app.inject({ method: "GET", url: "/sites/987654321" })).statusCode).toBe(404);
  });

  it("every site has a zone or is free, and the whole city loads quickly", async () => {
    const app = await build();
    const started = performance.now();
    const response = await app.inject({ method: "GET", url: "/sites?limit=5000" });
    const ms = performance.now() - started;
    const body = response.json();
    expect(body.features.length).toBeGreaterThan(100);
    for (const f of body.features) {
      const p = f.properties;
      expect(p.zone === null ? p.rateUahPerHour === null : typeof p.zone === "string").toBe(true);
    }
    console.log(
      `GET /sites (whole city): ${body.features.length} features, ${(response.rawPayload.length / 1024).toFixed(0)} KB, ${ms.toFixed(0)} ms`,
    );
    expect(ms).toBeLessThan(3000);
  });
});
