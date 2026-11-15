import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface ActiveSessionRow {
  id: number;
  siteId: number;
  siteName: string;
  startedAt: Date;
  /** The paid time ends at this moment. */
  paidUntil: Date;
}

/** A car whose paid time at a site has run out while its session is still open. */
export interface ExpiredRow {
  sessionId: number;
  plateEnc: string;
  startedAt: Date;
  paidUntil: Date;
  /** The car already got a fine at this site after its paid time ended. */
  fined: boolean;
}

export interface FineRow {
  id: number;
  vehicleId: number;
  siteId: number;
  siteName: string;
  issuedAt: Date;
  dueAt: Date;
  amountUah: number;
  status: "ISSUED" | "PAID";
  note: string | null;
}

export interface InspectorRepo {
  findVehicle(plateHash: string): Promise<number | null>;
  /** Finds the vehicle or creates one without an owner (a driver may register it later). */
  ensureVehicle(plateHash: string, plateEnc: string): Promise<number>;
  activeSessions(vehicleId: number): Promise<ActiveSessionRow[]>;
  /** Cars at the site whose paid time ended before `now`, the longest overdue first. */
  expiredAtSite(siteId: number, now: Date, limit: number): Promise<ExpiredRow[]>;
  unpaidFineCount(vehicleId: number): Promise<number>;
  /** How many fines the vehicle got at or after `since` (paid or not): the growing-fine counter. */
  countFinesSince(vehicleId: number, since: Date): Promise<number>;
  /**
   * Writes a fine unless the same vehicle already has a fine for this site issued after
   * `since` (a double tap, or two inspectors at once). Null in that case.
   */
  createFine(input: {
    vehicleId: number;
    inspectorId: number;
    siteId: number;
    issuedAt: Date;
    dueAt: Date;
    amountUah: number;
    note: string | null;
    since: Date;
  }): Promise<FineRow | null>;
}

interface RawFine {
  id: string;
  vehicle_id: string;
  site_id: string;
  site_name: string;
  issued_at: Date;
  due_at: Date;
  amount: string;
  status: "ISSUED" | "PAID";
  note: string | null;
}

const toFine = (r: RawFine): FineRow => ({
  id: Number(r.id),
  vehicleId: Number(r.vehicle_id),
  siteId: Number(r.site_id),
  siteName: r.site_name,
  issuedAt: r.issued_at,
  dueAt: r.due_at,
  amountUah: Number(r.amount),
  status: r.status,
  note: r.note,
});

export function createInspectorRepo(db: Kysely<Database>): InspectorRepo {
  return {
    async findVehicle(plateHash) {
      const result = await sql<{ id: string }>`
        SELECT id::text AS id FROM vehicles WHERE plate_hash = ${plateHash}`.execute(db);
      return result.rows[0] ? Number(result.rows[0].id) : null;
    },

    async ensureVehicle(plateHash, plateEnc) {
      await sql`
        INSERT INTO vehicles (plate_hash, plate_enc) VALUES (${plateHash}, ${plateEnc})
        ON CONFLICT (plate_hash) DO NOTHING`.execute(db);
      const result = await sql<{ id: string }>`
        SELECT id::text AS id FROM vehicles WHERE plate_hash = ${plateHash}`.execute(db);
      return Number(result.rows[0]!.id);
    },

    async activeSessions(vehicleId) {
      const result = await sql<{
        id: string;
        site_id: string;
        name: string;
        started_at: Date;
        paid_until: Date;
      }>`
        SELECT ps.id::text AS id, s.id::text AS site_id, s.name, ps.started_at, ps.paid_until
        FROM parking_sessions ps JOIN parking_sites s ON s.id = ps.site_id
        WHERE ps.vehicle_id = ${vehicleId} AND ps.status = 'ACTIVE'
        ORDER BY ps.started_at`.execute(db);
      return result.rows.map((r) => ({
        id: Number(r.id),
        siteId: Number(r.site_id),
        siteName: r.name,
        startedAt: r.started_at,
        paidUntil: r.paid_until,
      }));
    },

    async expiredAtSite(siteId, now, limit) {
      const result = await sql<{
        id: string;
        plate_enc: string;
        started_at: Date;
        paid_until: Date;
        fined: boolean;
      }>`
        SELECT ps.id::text AS id, v.plate_enc, ps.started_at, ps.paid_until,
               EXISTS (SELECT 1 FROM fines f
                       WHERE f.vehicle_id = ps.vehicle_id AND f.site_id = ps.site_id
                         AND f.issued_at >= ps.paid_until) AS fined
        FROM parking_sessions ps JOIN vehicles v ON v.id = ps.vehicle_id
        WHERE ps.site_id = ${siteId} AND ps.status = 'ACTIVE' AND ps.paid_until < ${now}
        ORDER BY ps.paid_until, ps.id LIMIT ${limit}`.execute(db);
      return result.rows.map((r) => ({
        sessionId: Number(r.id),
        plateEnc: r.plate_enc,
        startedAt: r.started_at,
        paidUntil: r.paid_until,
        fined: r.fined,
      }));
    },

    async unpaidFineCount(vehicleId) {
      const result = await sql<{ n: string }>`
        SELECT count(*) AS n FROM fines WHERE vehicle_id = ${vehicleId} AND status = 'ISSUED'`.execute(
        db,
      );
      return Number(result.rows[0]!.n);
    },

    async countFinesSince(vehicleId, since) {
      const result = await sql<{ n: string }>`
        SELECT count(*) AS n FROM fines
        WHERE vehicle_id = ${vehicleId} AND issued_at >= ${since}`.execute(db);
      return Number(result.rows[0]!.n);
    },

    async createFine(input) {
      const inserted = await sql<{ id: string }>`
        INSERT INTO fines (vehicle_id, inspector_id, site_id, issued_at, due_at, amount_uah,
                           status, note)
        SELECT ${input.vehicleId}, ${input.inspectorId}, ${input.siteId}, ${input.issuedAt},
               ${input.dueAt}, ${input.amountUah}, 'ISSUED', ${input.note}
        WHERE NOT EXISTS (
          SELECT 1 FROM fines
          WHERE vehicle_id = ${input.vehicleId} AND site_id = ${input.siteId}
            AND issued_at > ${input.since})
        RETURNING id::text AS id`.execute(db);
      const id = inserted.rows[0]?.id;
      if (!id) return null;
      const row = await sql<RawFine>`
        SELECT f.id::text AS id, f.vehicle_id::text AS vehicle_id, f.site_id::text AS site_id,
               s.name AS site_name, f.issued_at, f.due_at, f.amount_uah AS amount, f.status, f.note
        FROM fines f JOIN parking_sites s ON s.id = f.site_id WHERE f.id = ${id}`.execute(db);
      return toFine(row.rows[0]!);
    },
  };
}
