import type { PaidWindow } from "@smart-parking/domain";
import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface Bbox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export interface SiteRow {
  id: string;
  code: string;
  source: string;
  name: string;
  address: string | null;
  sector: string | null;
  kind: string;
  capacity: number;
  capacityDisabled: number;
  sourceDisabled: string;
  quality: string;
  evPlaces: number;
  scheduleText: string | null;
  fee: boolean | null;
  zone: string | null;
  zoneName: string | null;
  zoneColor: string | null;
  rateUahPerHour: number | null;
  paidWindows: PaidWindow[] | null;
  occupancy: number | null;
  /** Cars with a running paid session here right now (the ones the service knows about). */
  liveSessions: number;
  geometry: unknown;
  disabledGeo: unknown;
}

export interface ZoneRow {
  code: string;
  name: string;
  shortName: string;
  color: string;
  rateUahPerHour: number;
  billingStepMin: number;
  paidWindows: PaidWindow[];
  sites: number;
  capacity: number;
}

export interface SitesRepo {
  /** Public holidays as "YYYY-MM-DD" strings. */
  holidays(): Promise<string[]>;
  list(query: {
    bbox: Bbox | null;
    geometry: "full" | "centroid";
    limit: number;
    dayType: string;
    hour: number;
  }): Promise<{ rows: SiteRow[]; total: number }>;
  get(id: number, dayType: string, hour: number): Promise<SiteRow | null>;
  zones(): Promise<ZoneRow[]>;
}

interface RawSite {
  id: string;
  code: string;
  source: string;
  name: string;
  address: string | null;
  sector: string | null;
  kind: string;
  capacity: number;
  capacity_disabled: number;
  source_disabled: string;
  quality: string;
  ev_places: number;
  schedule_text: string | null;
  fee: boolean | null;
  zone: string | null;
  zone_name: string | null;
  zone_color: string | null;
  rate: string | null;
  paid_windows: PaidWindow[] | null;
  occupancy: string | null;
  live_sessions: number;
  geometry: unknown;
  disabled_geo: unknown;
}

function toSite(r: RawSite): SiteRow {
  return {
    id: r.id,
    code: r.code,
    source: r.source,
    name: r.name,
    address: r.address,
    sector: r.sector,
    kind: r.kind,
    capacity: r.capacity,
    capacityDisabled: r.capacity_disabled,
    sourceDisabled: r.source_disabled,
    quality: r.quality,
    evPlaces: r.ev_places,
    scheduleText: r.schedule_text,
    fee: r.fee,
    zone: r.zone,
    zoneName: r.zone_name,
    zoneColor: r.zone_color,
    rateUahPerHour: r.rate === null ? null : Number(r.rate),
    paidWindows: r.paid_windows,
    occupancy: r.occupancy === null ? null : Number(r.occupancy),
    liveSessions: Number(r.live_sessions),
    geometry: r.geometry,
    disabledGeo: r.disabled_geo,
  };
}

// Shared SELECT list: site + tariff zone + tariff + occupancy for the requested day type and hour.
const columns = (geometry: "full" | "centroid") => sql`
  s.id::text AS id, s.code, s.source, s.name, s.address, s.sector, s.kind, s.capacity,
  s.capacity_disabled, s.source_disabled, s.quality, s.ev_places, s.schedule_text, s.fee,
  z.code AS zone, z.name AS zone_name, z.color AS zone_color,
  t.rate_uah_per_hour AS rate, t.paid_windows, o.occupancy,
  COALESCE(ls.n, 0)::int AS live_sessions,
  ST_AsGeoJSON(${geometry === "full" ? sql.ref("s.geom") : sql.ref("s.centroid")}, 6)::json AS geometry,
  s.disabled_geo
`;

const joins = (dayType: string, hour: number) => sql`
  FROM parking_sites s
  LEFT JOIN tariff_zones z ON z.id = s.tariff_zone_id
  LEFT JOIN tariffs t ON t.id = z.tariff_id
  LEFT JOIN occupancy_profiles o
    ON o.site_id = s.id AND o.day_type = ${dayType} AND o.hour = ${hour}
  LEFT JOIN (
    SELECT site_id, count(*) AS n FROM parking_sessions
    WHERE status = 'ACTIVE' AND paid_until > now() GROUP BY site_id
  ) ls ON ls.site_id = s.id
`;

export function createSitesRepo(db: Kysely<Database>): SitesRepo {
  return {
    async holidays() {
      const result = await sql<{ d: string }>`
        SELECT to_char(date, 'YYYY-MM-DD') AS d FROM holidays`.execute(db);
      return result.rows.map((r) => r.d);
    },

    async list({ bbox, geometry, limit, dayType, hour }) {
      const filter = bbox
        ? sql`WHERE s.geom && ST_MakeEnvelope(${bbox.minLon}, ${bbox.minLat}, ${bbox.maxLon}, ${bbox.maxLat}, 4326)`
        : sql``;
      const rows = await sql<RawSite>`
        SELECT ${columns(geometry)} ${joins(dayType, hour)} ${filter}
        ORDER BY s.id LIMIT ${limit}`.execute(db);
      const total = await sql<{ n: string }>`
        SELECT count(*) AS n FROM parking_sites s ${filter}`.execute(db);
      return { rows: rows.rows.map(toSite), total: Number(total.rows[0]!.n) };
    },

    async get(id, dayType, hour) {
      const result = await sql<RawSite>`
        SELECT ${columns("full")} ${joins(dayType, hour)} WHERE s.id = ${id}`.execute(db);
      const row = result.rows[0];
      return row ? toSite(row) : null;
    },

    async zones() {
      const result = await sql<{
        code: string;
        name: string;
        short_name: string;
        color: string;
        rate: string;
        step: number;
        paid_windows: PaidWindow[];
        sites: string;
        capacity: string | null;
      }>`
        SELECT z.code, z.name, z.short_name, z.color, t.rate_uah_per_hour AS rate,
               t.billing_step_min AS step, t.paid_windows,
               count(s.id) AS sites, sum(s.capacity) AS capacity
        FROM tariff_zones z
        JOIN tariffs t ON t.id = z.tariff_id
        LEFT JOIN parking_sites s ON s.tariff_zone_id = z.id
        GROUP BY z.id, t.id
        ORDER BY z.sort_order`.execute(db);
      return result.rows.map((r) => ({
        code: r.code,
        name: r.name,
        shortName: r.short_name,
        color: r.color,
        rateUahPerHour: Number(r.rate),
        billingStepMin: r.step,
        paidWindows: r.paid_windows,
        sites: Number(r.sites),
        capacity: Number(r.capacity ?? 0),
      }));
    },
  };
}
