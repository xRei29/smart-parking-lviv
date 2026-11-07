import type { DayType, PaidWindow } from "@smart-parking/domain";
import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

/** A candidate point with everything the optimizer and the explanation need. */
export interface CandidateRow {
  id: number;
  siteId: number;
  lat: number;
  lng: number;
  siteName: string;
  address: string | null;
  zone: string | null;
  zoneName: string | null;
  tariff: {
    code: string;
    rateUahPerHour: number;
    billingStepMin: number;
    paidWindows: PaidWindow[];
    maxStayMin: number | null;
  } | null;
  /** Hourly occupancy per day type; null when the site has no profile. */
  occupancy: Record<DayType, number[]> | null;
}

export interface PlansRepo {
  holidays(): Promise<string[]>;
  /** Candidates within `radiusM` of any point, the nearest first, at most `limit`. */
  candidatesNear(
    points: { lat: number; lng: number }[],
    radiusM: number,
    limit: number,
  ): Promise<CandidateRow[]>;
  saveRequest(request: unknown, result: unknown, computedMs: number): Promise<void>;
}

interface RawCandidate {
  id: string;
  site_id: string;
  lat: number;
  lng: number;
  site_name: string;
  address: string | null;
  zone: string | null;
  zone_name: string | null;
  rate: string | null;
  step: number | null;
  paid_windows: PaidWindow[] | null;
  max_stay: number | null;
}

export function createPlansRepo(db: Kysely<Database>): PlansRepo {
  return {
    async holidays() {
      const result = await sql<{ d: string }>`
        SELECT to_char(date, 'YYYY-MM-DD') AS d FROM holidays`.execute(db);
      return result.rows.map((r) => r.d);
    },

    async candidatesNear(points, radiusM, limit) {
      if (points.length === 0) return [];
      const values = sql.join(points.map((p) => sql`(${p.lng}::float8, ${p.lat}::float8)`));
      const found = await sql<RawCandidate>`
        SELECT c.id::text AS id, c.site_id::text AS site_id,
               ST_Y(c.geom) AS lat, ST_X(c.geom) AS lng,
               s.name AS site_name, s.address, z.code AS zone, z.name AS zone_name,
               t.rate_uah_per_hour AS rate, t.billing_step_min AS step,
               t.paid_windows, t.max_stay_min AS max_stay
        FROM parking_candidates c
        JOIN parking_sites s ON s.id = c.site_id
        LEFT JOIN tariff_zones z ON z.id = s.tariff_zone_id
        LEFT JOIN tariffs t ON t.id = z.tariff_id
        CROSS JOIN LATERAL (
          SELECT min(ST_Distance(c.geom::geography,
                                 ST_SetSRID(ST_MakePoint(p.x, p.y), 4326)::geography)) AS dist
          FROM (VALUES ${values}) AS p(x, y)
        ) d
        WHERE d.dist <= ${radiusM}
        ORDER BY d.dist, c.id
        LIMIT ${limit}`.execute(db);
      if (found.rows.length === 0) return [];

      const siteIds = [...new Set(found.rows.map((r) => Number(r.site_id)))];
      const profiles = await sql<{ site_id: string; day_type: DayType; hour: number; occ: string }>`
        SELECT site_id::text AS site_id, day_type, hour, occupancy AS occ
        FROM occupancy_profiles WHERE site_id = ANY(${sql.val(siteIds)}::bigint[])`.execute(db);

      const bySite = new Map<number, Record<DayType, number[]>>();
      for (const p of profiles.rows) {
        const key = Number(p.site_id);
        let entry = bySite.get(key);
        if (!entry) {
          entry = { weekday: [], saturday: [], sunday_holiday: [] };
          bySite.set(key, entry);
        }
        entry[p.day_type][p.hour] = Number(p.occ);
      }
      // A profile is usable only when all 24 hours of every day type are present.
      const complete = (e: Record<DayType, number[]>) =>
        (Object.values(e) as number[][]).every(
          (hours) => hours.length === 24 && hours.every((h) => h !== undefined),
        );

      return found.rows.map((r) => {
        const profile = bySite.get(Number(r.site_id));
        return {
          id: Number(r.id),
          siteId: Number(r.site_id),
          lat: r.lat,
          lng: r.lng,
          siteName: r.site_name,
          address: r.address,
          zone: r.zone,
          zoneName: r.zone_name,
          tariff:
            r.zone && r.rate !== null && r.step !== null && r.paid_windows
              ? {
                  code: r.zone,
                  rateUahPerHour: Number(r.rate),
                  billingStepMin: r.step,
                  paidWindows: r.paid_windows,
                  maxStayMin: r.max_stay,
                }
              : null,
          occupancy: profile && complete(profile) ? profile : null,
        };
      });
    },

    async saveRequest(request, result, computedMs) {
      await sql`
        INSERT INTO plan_requests (request, result, computed_ms)
        VALUES (${JSON.stringify(request)}::jsonb, ${JSON.stringify(result)}::jsonb, ${computedMs})`.execute(
        db,
      );
    },
  };
}
