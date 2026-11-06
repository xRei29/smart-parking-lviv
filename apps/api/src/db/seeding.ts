// Loads reference and parking data into the database. Safe to run repeatedly: sites are
// upserted by their `code`, obsolete ones are removed, derived data (exclusions, candidates,
// occupancy) is rebuilt inside one transaction.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { DAY_TYPES, occupancyProfile } from "@smart-parking/domain";
import { type Kysely, sql } from "kysely";
import type { Database } from "./client.js";

const DATA_DIR = fileURLToPath(new URL("../../../../data/", import.meta.url));

/** An OSM object closer than this to a site from the optional override file is removed. */
const OVERRIDE_RADIUS_M = 100;
/** Distance between parking candidate points along a line, meters. */
const CANDIDATE_STEP_M = 50;
/** A usable stretch shorter than one parking slot gets no candidate. */
const MIN_STRETCH_M = 5.5;
const OCCUPANCY_BATCH_ROWS = 20_000;

// ---- input files ------------------------------------------------------------------------

interface ZoneFile {
  zones: {
    code: string;
    name: string;
    shortName: string;
    color: string;
    priceUahPerHour: number;
    scheduleText: string;
    paidWindow: { days: number[]; from: string; to: string };
  }[];
}
interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
}
interface HolidayFile {
  holidays: { date: string; name: string }[];
}

async function readJson<T>(relative: string): Promise<T> {
  return JSON.parse(await readFile(`${DATA_DIR}${relative}`, "utf8")) as T;
}

async function readFeatures(relative: string): Promise<Feature[]> {
  return (await readJson<{ features: Feature[] }>(relative)).features;
}

// ---- normalized site row ----------------------------------------------------------------

export interface SiteRow {
  code: string;
  source: "real" | "osm";
  externalId: string | null;
  osmId: string | null;
  slug: string | null;
  name: string;
  address: string | null;
  sector: string | null;
  kind: string;
  zone: string | null;
  capacity: number;
  capacityDisabled: number;
  sourceDisabled: string;
  quality: string;
  evPlaces: number;
  disabledGeo: unknown[];
  scheduleText: string | null;
  fee: boolean | null;
  orientation: string | null;
  effectiveLengthM: number | null;
  areaM2: number | null;
  isDemo: boolean;
  geometry: Feature["geometry"];
}

const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

/** Maps a GeoJSON feature (our import format, see docs/SITES_FORMAT.md) to a database row. */
export function toSiteRow(f: Feature): SiteRow {
  const p = f.properties;
  const source = p["source"] === "osm" ? "osm" : "real";
  return {
    code: String(p["code"]),
    source,
    externalId: str(p["external_id"]),
    osmId: str(p["osm_id"]),
    slug: str(p["slug"]),
    name: String(p["name"]),
    address: str(p["address"]),
    sector: str(p["sector"]),
    kind: String(p["kind"] ?? "street"),
    zone: str(p["zone"]),
    capacity: num(p["capacity"]) ?? 0,
    capacityDisabled: num(p["capacity_disabled"]) ?? 0,
    sourceDisabled: str(p["source_disabled"]) ?? (source === "osm" ? "modelled" : "official"),
    quality: str(p["quality"]) ?? (source === "osm" ? "estimated" : "official"),
    evPlaces: num(p["ev_places"]) ?? 0,
    disabledGeo: Array.isArray(p["disabled_geo"]) ? p["disabled_geo"] : [],
    scheduleText: str(p["schedule_text"]),
    fee: typeof p["fee"] === "boolean" ? p["fee"] : null,
    orientation: str(p["orientation"]),
    effectiveLengthM: num(p["effective_length_m"]),
    areaM2: num(p["area_m2"]),
    isDemo: p["is_demo"] === true,
    geometry: f.geometry,
  };
}

// ---- seeding ----------------------------------------------------------------------------

export interface SeedSummary {
  tariffs: number;
  zones: number;
  holidays: number;
  sites: { real: number; osm: number; removedByOverride: number };
  exclusions: number;
  candidates: number;
  occupancyRows: number;
  ms: number;
}

export async function runSeed(db: Kysely<Database>): Promise<SeedSummary> {
  const started = Date.now();

  const zoneFile = await readJson<ZoneFile>("real/zones.json");
  const holidayFile = await readJson<HolidayFile>("seed/holidays.json");
  const overridePath = `${DATA_DIR}sites.real.geojson`;
  const hasOverride = existsSync(overridePath);

  const rows: SiteRow[] = [
    ...(await readFeatures("real/sites.real.geojson")).map(toSiteRow),
    ...(await readFeatures("osm/parking.sites.geojson")).map(toSiteRow),
  ];
  const overrideRows = hasOverride ? (await readFeatures("sites.real.geojson")).map(toSiteRow) : [];
  const allRows = [...rows, ...overrideRows.map((r) => ({ ...r, source: "real" as const }))];
  const exclusionFeatures = await readFeatures("osm/parking.exclusions.geojson");

  const summary = await db.transaction().execute(async (trx) => {
    // 1. tariffs, tariff zones, holidays
    for (const [index, zone] of zoneFile.zones.entries()) {
      await sql`
        INSERT INTO tariffs (code, name, rate_uah_per_hour, billing_step_min, paid_windows)
        VALUES (${zone.code}, ${zone.name}, ${zone.priceUahPerHour}, 15,
                ${JSON.stringify([zone.paidWindow])}::jsonb)
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name, rate_uah_per_hour = EXCLUDED.rate_uah_per_hour,
          billing_step_min = EXCLUDED.billing_step_min, paid_windows = EXCLUDED.paid_windows
      `.execute(trx);
      await sql`
        INSERT INTO tariff_zones (code, name, short_name, color, sort_order, tariff_id)
        VALUES (${zone.code}, ${zone.name}, ${zone.shortName}, ${zone.color}, ${index + 1},
                (SELECT id FROM tariffs WHERE code = ${zone.code}))
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name, short_name = EXCLUDED.short_name, color = EXCLUDED.color,
          sort_order = EXCLUDED.sort_order, tariff_id = EXCLUDED.tariff_id
      `.execute(trx);
    }
    for (const h of holidayFile.holidays) {
      await sql`
        INSERT INTO holidays (date, name) VALUES (${h.date}::date, ${h.name})
        ON CONFLICT (date) DO UPDATE SET name = EXCLUDED.name
      `.execute(trx);
    }

    // 2. sites (upsert by code), then drop the ones that are no longer in the input
    for (const r of allRows) {
      const geoJson = JSON.stringify(r.geometry);
      const isPolygon = r.geometry.type === "Polygon" || r.geometry.type === "MultiPolygon";
      await sql`
        INSERT INTO parking_sites (
          code, source, external_id, osm_id, slug, name, address, sector, kind, geom, centroid,
          capacity, capacity_disabled, source_disabled, quality, tariff_zone_id, ev_places,
          disabled_geo, schedule_text, fee, orientation, effective_length_m, area_m2, is_demo)
        SELECT ${r.code}, ${r.source}, ${r.externalId}, ${r.osmId}, ${r.slug}, ${r.name},
               ${r.address}, ${r.sector}, ${r.kind}, geom, ST_PointOnSurface(geom),
               ${r.capacity}, ${r.capacityDisabled}, ${r.sourceDisabled}, ${r.quality},
               (SELECT id FROM tariff_zones WHERE code = ${r.zone}::text), ${r.evPlaces},
               ${JSON.stringify(r.disabledGeo)}::jsonb, ${r.scheduleText}, ${r.fee},
               ${r.orientation}, ${r.effectiveLengthM}, ${r.areaM2}, ${r.isDemo}
        FROM (
          SELECT CASE WHEN ${isPolygon}
                   THEN ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${geoJson}), 4326)), 3))
                   ELSE ST_SetSRID(ST_GeomFromGeoJSON(${geoJson}), 4326) END AS geom
        ) g
        ON CONFLICT (code) DO UPDATE SET
          source = EXCLUDED.source, external_id = EXCLUDED.external_id, osm_id = EXCLUDED.osm_id,
          slug = EXCLUDED.slug, name = EXCLUDED.name, address = EXCLUDED.address,
          sector = EXCLUDED.sector, kind = EXCLUDED.kind, geom = EXCLUDED.geom,
          centroid = EXCLUDED.centroid, capacity = EXCLUDED.capacity,
          capacity_disabled = EXCLUDED.capacity_disabled, source_disabled = EXCLUDED.source_disabled,
          quality = EXCLUDED.quality, tariff_zone_id = EXCLUDED.tariff_zone_id,
          ev_places = EXCLUDED.ev_places, disabled_geo = EXCLUDED.disabled_geo,
          schedule_text = EXCLUDED.schedule_text, fee = EXCLUDED.fee,
          orientation = EXCLUDED.orientation, effective_length_m = EXCLUDED.effective_length_m,
          area_m2 = EXCLUDED.area_m2, is_demo = EXCLUDED.is_demo
      `.execute(trx);
    }
    const codes = allRows.map((r) => r.code);
    await sql`DELETE FROM parking_sites WHERE NOT (code = ANY(${codes}::text[]))`.execute(trx);

    // The optional override file wins: OSM sites next to its sites are removed.
    let removedByOverride = 0;
    if (overrideRows.length > 0) {
      const overrideCodes = overrideRows.map((r) => r.code);
      const result = await sql`
        DELETE FROM parking_sites o
        WHERE o.source = 'osm' AND EXISTS (
          SELECT 1 FROM parking_sites r
          WHERE r.code = ANY(${overrideCodes}::text[])
            AND ST_DWithin(o.geom::geography, r.geom::geography, ${OVERRIDE_RADIUS_M}))
      `.execute(trx);
      removedByOverride = Number(result.numAffectedRows ?? 0);
    }

    // 3. exclusions of street sites (only OSM ones have them)
    await sql`DELETE FROM zone_exclusions`.execute(trx);
    for (const f of exclusionFeatures) {
      await sql`
        INSERT INTO zone_exclusions (site_id, geom, reason)
        SELECT id, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(f.geometry)}), 4326),
               ${String(f.properties["reason"])}
        FROM parking_sites WHERE code = ${String(f.properties["site_code"])}
      `.execute(trx);
    }

    // 4. parking candidates
    await sql`DELETE FROM parking_candidates`.execute(trx);
    await insertCandidates(trx);

    // 5. simulated occupancy (DEMO data)
    await sql`DELETE FROM occupancy_profiles`.execute(trx);
    const occupancyRows = await insertOccupancy(trx);

    const count = async (table: string): Promise<number> =>
      Number(
        (await sql<{ n: string }>`SELECT count(*) AS n FROM ${sql.table(table)}`.execute(trx))
          .rows[0]!.n,
      );
    const bySource = (
      await sql<{ source: string; n: string }>`
        SELECT source, count(*) AS n FROM parking_sites GROUP BY source`.execute(trx)
    ).rows;
    const siteCount = (source: string): number =>
      Number(bySource.find((row) => row.source === source)?.n ?? 0);

    return {
      tariffs: await count("tariffs"),
      zones: await count("tariff_zones"),
      holidays: await count("holidays"),
      sites: { real: siteCount("real"), osm: siteCount("osm"), removedByOverride },
      exclusions: await count("zone_exclusions"),
      candidates: await count("parking_candidates"),
      occupancyRows,
    };
  });

  return { ...summary, ms: Date.now() - started };
}

type Trx = Parameters<Parameters<ReturnType<Kysely<Database>["transaction"]>["execute"]>[0]>[0];

/**
 * Candidate points (the places the optimizer chooses from):
 *  - lines: every ~50 m along the usable (non-excluded) stretches, in the middle of each piece;
 *    the shares of a site sum to its capacity;
 *  - polygons: a 50 m grid inside the polygon (UTM 35N), at least one point;
 *  - points: the point itself.
 */
async function insertCandidates(trx: Trx): Promise<void> {
  await sql`
    WITH line_sites AS (
      SELECT s.id, s.capacity,
             CASE WHEN ex.u IS NULL THEN s.geom ELSE ST_Difference(s.geom, ex.u) END AS usable
      FROM parking_sites s
      LEFT JOIN (SELECT site_id, ST_Union(geom) AS u FROM zone_exclusions GROUP BY site_id) ex
        ON ex.site_id = s.id
      WHERE GeometryType(s.geom) IN ('LINESTRING', 'MULTILINESTRING')
    ), parts AS (
      SELECT ls.id AS site_id, ls.capacity, d.path[1] AS part, d.geom AS comp,
             ST_Length(d.geom::geography) AS len
      FROM line_sites ls,
           LATERAL ST_Dump(ST_LineMerge(ST_CollectionExtract(ls.usable, 2))) d
    ), good AS (
      SELECT * FROM parts WHERE len >= ${MIN_STRETCH_M}
    ), totals AS (
      SELECT site_id, SUM(len) AS total FROM good GROUP BY site_id
    ), points AS (
      SELECT g.site_id, g.part, i,
             ST_LineInterpolatePoint(g.comp, (i + 0.5) / n.n) AS geom,
             g.capacity * (g.len / n.n) / t.total AS share
      FROM good g
      JOIN totals t ON t.site_id = g.site_id,
      LATERAL (SELECT GREATEST(1, ROUND(g.len / ${CANDIDATE_STEP_M}))::int AS n) n,
      LATERAL generate_series(0, n.n - 1) AS i
    )
    INSERT INTO parking_candidates (site_id, seq, geom, capacity_share)
    SELECT site_id, ROW_NUMBER() OVER (PARTITION BY site_id ORDER BY part, i), geom, share
    FROM points
  `.execute(trx);

  await sql`
    WITH poly AS (
      SELECT id, capacity, g AS g4326, ST_Transform(g, 32635) AS g
      FROM (SELECT id, capacity, ST_MakeValid(geom) AS g FROM parking_sites
            WHERE GeometryType(geom) IN ('POLYGON', 'MULTIPOLYGON')) x
    ), pts AS (
      SELECT p.id AS site_id, p.capacity, ST_Transform(ST_Centroid(c.geom), 4326) AS geom
      FROM poly p, LATERAL ST_SquareGrid(${CANDIDATE_STEP_M}, p.g) c
      WHERE ST_Contains(p.g, ST_Centroid(c.geom))
    ), chosen AS (
      SELECT site_id, capacity, geom FROM pts
      UNION ALL
      SELECT p.id, p.capacity, ST_PointOnSurface(p.g4326)
      FROM poly p WHERE NOT EXISTS (SELECT 1 FROM pts WHERE pts.site_id = p.id)
    )
    INSERT INTO parking_candidates (site_id, seq, geom, capacity_share)
    SELECT site_id, ROW_NUMBER() OVER (PARTITION BY site_id ORDER BY ST_X(geom), ST_Y(geom)),
           geom, capacity::numeric / COUNT(*) OVER (PARTITION BY site_id)
    FROM chosen
  `.execute(trx);

  // Point sites, and line sites whose usable stretches are all too short.
  await sql`
    INSERT INTO parking_candidates (site_id, seq, geom, capacity_share)
    SELECT s.id, 1, ST_PointOnSurface(s.geom), s.capacity
    FROM parking_sites s
    WHERE NOT EXISTS (SELECT 1 FROM parking_candidates c WHERE c.site_id = s.id)
  `.execute(trx);
}

async function insertOccupancy(trx: Trx): Promise<number> {
  const sites = (
    await sql<{ id: string; code: string; zone: string | null }>`
      SELECT s.id, s.code, z.code AS zone
      FROM parking_sites s LEFT JOIN tariff_zones z ON z.id = s.tariff_zone_id
      ORDER BY s.id`.execute(trx)
  ).rows;

  const siteIds: string[] = [];
  const dayTypes: string[] = [];
  const hours: number[] = [];
  const values: number[] = [];
  let total = 0;

  const flush = async (): Promise<void> => {
    if (siteIds.length === 0) return;
    await sql`
      INSERT INTO occupancy_profiles (site_id, day_type, hour, occupancy)
      SELECT * FROM unnest(${siteIds}::bigint[], ${dayTypes}::text[], ${hours}::smallint[],
                           ${values}::numeric[])
    `.execute(trx);
    total += siteIds.length;
    siteIds.length = dayTypes.length = hours.length = values.length = 0;
  };

  for (const site of sites) {
    const profile = occupancyProfile(site.code, site.zone);
    for (const dayType of DAY_TYPES) {
      profile[dayType].forEach((occupancy, hour) => {
        siteIds.push(site.id);
        dayTypes.push(dayType);
        hours.push(hour);
        values.push(occupancy);
      });
    }
    if (siteIds.length >= OCCUPANCY_BATCH_ROWS) await flush();
  }
  await flush();
  return total;
}
