import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface DayRevenueRow {
  /** The day in Kyiv time, "2026-11-15". */
  date: string;
  sessionsUah: number;
  finesUah: number;
}

export interface ZoneRevenueRow {
  zone: string;
  zoneName: string;
  color: string;
  sessionsUah: number;
  finesUah: number;
}

export interface HotspotRow {
  siteId: number;
  name: string;
  lat: number;
  lng: number;
  /** Fines written at this site in the period. */
  fines: number;
}

export interface AnalyticsRepo {
  revenueByDay(since: Date): Promise<DayRevenueRow[]>;
  revenueByZone(since: Date): Promise<ZoneRevenueRow[]>;
  hotspots(since: Date, limit: number): Promise<HotspotRow[]>;
}

export function createAnalyticsRepo(db: Kysely<Database>): AnalyticsRepo {
  return {
    async revenueByDay(since) {
      const result = await sql<{ day: string; sessions: string; fines: string }>`
        SELECT to_char((p.updated_at AT TIME ZONE 'Europe/Kyiv')::date, 'YYYY-MM-DD') AS day,
               COALESCE(sum(p.amount_uah) FILTER (WHERE p.target_type IN ('session', 'order')), 0) AS sessions,
               COALESCE(sum(p.amount_uah) FILTER (WHERE p.target_type = 'fine'), 0) AS fines
        FROM payments p
        WHERE p.status = 'SUCCEEDED' AND p.updated_at >= ${since}
        GROUP BY 1 ORDER BY 1`.execute(db);
      return result.rows.map((r) => ({
        date: r.day,
        sessionsUah: Number(r.sessions),
        finesUah: Number(r.fines),
      }));
    },

    async revenueByZone(since) {
      const result = await sql<{
        zone: string;
        name: string;
        color: string;
        sessions: string;
        fines: string;
      }>`
        SELECT z.code AS zone, z.name, z.color,
               COALESCE(sum(p.amount_uah) FILTER (WHERE p.target_type IN ('session', 'order')), 0) AS sessions,
               COALESCE(sum(p.amount_uah) FILTER (WHERE p.target_type = 'fine'), 0) AS fines
        FROM payments p
        LEFT JOIN parking_sessions ps ON p.target_type = 'session' AND ps.id = p.target_id
        LEFT JOIN parking_orders o ON p.target_type = 'order' AND o.id = p.target_id
        LEFT JOIN fines f ON p.target_type = 'fine' AND f.id = p.target_id
        JOIN parking_sites s ON s.id = COALESCE(ps.site_id, o.site_id, f.site_id)
        JOIN tariff_zones z ON z.id = s.tariff_zone_id
        WHERE p.status = 'SUCCEEDED' AND p.updated_at >= ${since}
        GROUP BY z.code, z.name, z.color, z.sort_order
        ORDER BY z.sort_order`.execute(db);
      return result.rows.map((r) => ({
        zone: r.zone,
        zoneName: r.name,
        color: r.color,
        sessionsUah: Number(r.sessions),
        finesUah: Number(r.fines),
      }));
    },

    async hotspots(since, limit) {
      const result = await sql<{
        id: string;
        name: string;
        lat: number;
        lng: number;
        n: string;
      }>`
        SELECT s.id::text AS id, s.name, ST_Y(s.centroid) AS lat, ST_X(s.centroid) AS lng,
               count(*) AS n
        FROM fines f JOIN parking_sites s ON s.id = f.site_id
        WHERE f.issued_at >= ${since}
        GROUP BY s.id, s.name, s.centroid
        ORDER BY n DESC, s.id LIMIT ${limit}`.execute(db);
      return result.rows.map((r) => ({
        siteId: Number(r.id),
        name: r.name,
        lat: Number(r.lat),
        lng: Number(r.lng),
        fines: Number(r.n),
      }));
    },
  };
}
