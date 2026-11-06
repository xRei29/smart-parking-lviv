import { createDb } from "./client.js";
import { describe, expect, it } from "vitest";
import { runSeed, toSiteRow } from "./seeding.js";
import { sql } from "kysely";

// Load ../../.env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

describe("toSiteRow", () => {
  it("maps an official lot", () => {
    const row = toSiteRow({
      properties: {
        code: "real:B1000",
        source: "real",
        external_id: 1,
        name: "пл. Осмомисла",
        kind: "street",
        zone: "I",
        capacity: 6,
        capacity_disabled: 1,
        source_disabled: "official",
        quality: "official",
        disabled_geo: [[24.029, 49.8447]],
      },
      geometry: { type: "Point", coordinates: [24.029, 49.8447] },
    });
    expect(row).toMatchObject({
      code: "real:B1000",
      source: "real",
      externalId: "1",
      zone: "I",
      capacity: 6,
      capacityDisabled: 1,
      sourceDisabled: "official",
      quality: "official",
    });
    expect(row.disabledGeo).toHaveLength(1);
  });

  it("fills sensible defaults for OSM sites and for the override file format", () => {
    const osm = toSiteRow({
      properties: { code: "osm:w1", source: "osm", name: "Паркінг", capacity: 10 },
      geometry: { type: "Point", coordinates: [24, 49.8] },
    });
    expect(osm).toMatchObject({
      zone: null,
      sourceDisabled: "modelled",
      quality: "estimated",
      capacityDisabled: 0,
    });

    const own = toSiteRow({
      properties: { code: "real:X1", name: "Мій майданчик", capacity: 4, zone: "II" },
      geometry: { type: "Point", coordinates: [24, 49.8] },
    });
    expect(own).toMatchObject({ source: "real", sourceDisabled: "official", quality: "official" });
  });
});

// Integration test against a real PostGIS database (docker compose up, pnpm db:migrate).
describe.skipIf(!process.env["DATABASE_URL"])("runSeed (needs the database)", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");

  it("loads the data and is repeatable", { timeout: 120_000 }, async () => {
    const first = await runSeed(db);
    const second = await runSeed(db);

    // More than 100 sites; official lots are exactly the 135 from the city catalog.
    expect(first.sites.real).toBe(135);
    expect(first.sites.real + first.sites.osm).toBeGreaterThan(100);
    expect(first.zones).toBe(6);
    expect(first.holidays).toBeGreaterThan(0);

    // Running twice gives the same numbers: no duplicates.
    expect({ ...second, ms: 0 }).toEqual({ ...first, ms: 0 });

    // Every official lot has a tariff zone; the rest is free (zone = NULL).
    const noZone = await sql<{ n: string }>`
      SELECT count(*) AS n FROM parking_sites WHERE source = 'real' AND tariff_zone_id IS NULL`.execute(
      db,
    );
    expect(Number(noZone.rows[0]!.n)).toBe(0);
    const osmWithZone = await sql<{ n: string }>`
      SELECT count(*) AS n FROM parking_sites WHERE source = 'osm' AND tariff_zone_id IS NOT NULL`.execute(
      db,
    );
    expect(Number(osmWithZone.rows[0]!.n)).toBe(0);

    // Every site has at least one candidate, and the shares of a site sum to its capacity.
    const noCandidates = await sql<{ n: string }>`
      SELECT count(*) AS n FROM parking_sites s
      WHERE NOT EXISTS (SELECT 1 FROM parking_candidates c WHERE c.site_id = s.id)`.execute(db);
    expect(Number(noCandidates.rows[0]!.n)).toBe(0);
    const badShares = await sql<{ n: string }>`
      SELECT count(*) AS n FROM parking_sites s
      JOIN (SELECT site_id, sum(capacity_share) AS total FROM parking_candidates GROUP BY 1) c
        ON c.site_id = s.id
      WHERE abs(s.capacity - c.total) > 0.05`.execute(db);
    expect(Number(badShares.rows[0]!.n)).toBe(0);

    // Occupancy: 3 day types x 24 hours for each site.
    const perSite = await sql<{ n: string }>`
      SELECT count(*) AS n FROM (
        SELECT site_id FROM occupancy_profiles GROUP BY site_id HAVING count(*) <> 72) t`.execute(
      db,
    );
    expect(Number(perSite.rows[0]!.n)).toBe(0);
  });
});
