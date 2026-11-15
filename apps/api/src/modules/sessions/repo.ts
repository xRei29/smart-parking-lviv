import type { PaidWindow } from "@smart-parking/domain";
import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface SiteTariff {
  rateUahPerHour: number;
  billingStepMin: number;
  paidWindows: PaidWindow[];
  maxStayMin: number | null;
}

/** A parking site with its tariff; `tariff` is null for free parking. */
export interface SiteWithTariff {
  siteId: number;
  name: string;
  address: string | null;
  zone: string | null;
  zoneName: string | null;
  tariff: SiteTariff | null;
}

export interface SessionRow extends SiteWithTariff {
  id: number;
  userId: number;
  vehicleId: number;
  plateEnc: string;
  startedAt: Date;
  stoppedAt: Date | null;
  status: "ACTIVE" | "COMPLETED";
  /** The sum of everything paid for this session. */
  feeUah: number | null;
  /** The paid time ends at this moment; the car must leave or the session must be extended. */
  paidUntil: Date | null;
}

export interface SessionsRepo {
  holidays(): Promise<string[]>;
  findSite(siteId: number): Promise<SiteWithTariff | null>;
  /** The given vehicle of the user, or the user's active one when `vehicleId` is omitted. */
  resolveVehicle(userId: number, vehicleId: number | undefined): Promise<number | null>;
  listActive(userId: number): Promise<SessionRow[]>;
  /** Completed sessions, newest first. */
  listCompleted(userId: number, limit: number): Promise<SessionRow[]>;
  get(id: number): Promise<SessionRow | null>;
  /** Completes an ACTIVE session; null if it is not active (already stopped). */
  complete(id: number, stoppedAt: Date): Promise<SessionRow | null>;
  /** Completes the user's sessions whose paid time ended before `cutoff` (the car has left). */
  closeExpired(userId: number, cutoff: Date): Promise<void>;
}

interface RawSession {
  id: string;
  user_id: string;
  vehicle_id: string;
  plate_enc: string;
  site_id: string;
  site_name: string;
  address: string | null;
  zone: string | null;
  zone_name: string | null;
  rate: string | null;
  step: number | null;
  paid_windows: PaidWindow[] | null;
  max_stay: number | null;
  started_at: Date;
  stopped_at: Date | null;
  status: "ACTIVE" | "COMPLETED";
  fee_uah: string | null;
  paid_until: Date | null;
}

function toTariff(r: {
  rate: string | null;
  step: number | null;
  paid_windows: PaidWindow[] | null;
  max_stay: number | null;
}): SiteTariff | null {
  if (r.rate === null || r.step === null || !r.paid_windows) return null;
  return {
    rateUahPerHour: Number(r.rate),
    billingStepMin: r.step,
    paidWindows: r.paid_windows,
    maxStayMin: r.max_stay,
  };
}

const toSession = (r: RawSession): SessionRow => ({
  id: Number(r.id),
  userId: Number(r.user_id),
  vehicleId: Number(r.vehicle_id),
  plateEnc: r.plate_enc,
  siteId: Number(r.site_id),
  name: r.site_name,
  address: r.address,
  zone: r.zone,
  zoneName: r.zone_name,
  tariff: toTariff(r),
  startedAt: r.started_at,
  stoppedAt: r.stopped_at,
  status: r.status,
  feeUah: r.fee_uah === null ? null : Number(r.fee_uah),
  paidUntil: r.paid_until,
});

// Session + vehicle plate + site + tariff in one row.
const SELECT_SESSION = sql`
  SELECT ps.id::text AS id, ps.user_id::text AS user_id, ps.vehicle_id::text AS vehicle_id,
         v.plate_enc, s.id::text AS site_id, s.name AS site_name, s.address,
         z.code AS zone, z.name AS zone_name,
         t.rate_uah_per_hour AS rate, t.billing_step_min AS step, t.paid_windows,
         t.max_stay_min AS max_stay,
         ps.started_at, ps.stopped_at, ps.status, ps.fee_uah, ps.paid_until
  FROM parking_sessions ps
  JOIN vehicles v ON v.id = ps.vehicle_id
  JOIN parking_sites s ON s.id = ps.site_id
  LEFT JOIN tariff_zones z ON z.id = s.tariff_zone_id
  LEFT JOIN tariffs t ON t.id = z.tariff_id
`;

export function createSessionsRepo(db: Kysely<Database>): SessionsRepo {
  async function load(id: number): Promise<SessionRow | null> {
    const result = await sql<RawSession>`${SELECT_SESSION} WHERE ps.id = ${id}`.execute(db);
    return result.rows[0] ? toSession(result.rows[0]) : null;
  }

  return {
    async holidays() {
      const result = await sql<{ d: string }>`
        SELECT to_char(date, 'YYYY-MM-DD') AS d FROM holidays`.execute(db);
      return result.rows.map((r) => r.d);
    },

    async findSite(siteId) {
      const result = await sql<{
        site_id: string;
        site_name: string;
        address: string | null;
        zone: string | null;
        zone_name: string | null;
        rate: string | null;
        step: number | null;
        paid_windows: PaidWindow[] | null;
        max_stay: number | null;
      }>`
        SELECT s.id::text AS site_id, s.name AS site_name, s.address,
               z.code AS zone, z.name AS zone_name,
               t.rate_uah_per_hour AS rate, t.billing_step_min AS step, t.paid_windows,
               t.max_stay_min AS max_stay
        FROM parking_sites s
        LEFT JOIN tariff_zones z ON z.id = s.tariff_zone_id
        LEFT JOIN tariffs t ON t.id = z.tariff_id
        WHERE s.id = ${siteId}`.execute(db);
      const r = result.rows[0];
      if (!r) return null;
      return {
        siteId: Number(r.site_id),
        name: r.site_name,
        address: r.address,
        zone: r.zone,
        zoneName: r.zone_name,
        tariff: toTariff(r),
      };
    },

    async resolveVehicle(userId, vehicleId) {
      const result =
        vehicleId === undefined
          ? await sql<{ id: string }>`
              SELECT vehicle_id::text AS id FROM user_vehicles
              WHERE user_id = ${userId} AND is_active`.execute(db)
          : await sql<{ id: string }>`
              SELECT vehicle_id::text AS id FROM user_vehicles
              WHERE user_id = ${userId} AND vehicle_id = ${vehicleId}`.execute(db);
      return result.rows[0] ? Number(result.rows[0].id) : null;
    },

    async listActive(userId) {
      const result = await sql<RawSession>`
        ${SELECT_SESSION} WHERE ps.user_id = ${userId} AND ps.status = 'ACTIVE'
        ORDER BY ps.started_at`.execute(db);
      return result.rows.map(toSession);
    },

    async listCompleted(userId, limit) {
      const result = await sql<RawSession>`
        ${SELECT_SESSION} WHERE ps.user_id = ${userId} AND ps.status = 'COMPLETED'
        ORDER BY ps.stopped_at DESC, ps.id DESC LIMIT ${limit}`.execute(db);
      return result.rows.map(toSession);
    },

    get: load,

    async complete(id, stoppedAt) {
      const updated = await sql<{ id: string }>`
        UPDATE parking_sessions
        SET status = 'COMPLETED', stopped_at = GREATEST(started_at, ${stoppedAt})
        WHERE id = ${id} AND status = 'ACTIVE' RETURNING id::text AS id`.execute(db);
      return updated.rows[0] ? load(id) : null;
    },

    async closeExpired(userId, cutoff) {
      await sql`
        UPDATE parking_sessions
        SET status = 'COMPLETED', stopped_at = GREATEST(started_at, paid_until)
        WHERE user_id = ${userId} AND status = 'ACTIVE' AND paid_until < ${cutoff}`.execute(db);
    },
  };
}
