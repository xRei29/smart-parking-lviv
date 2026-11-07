import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface ActiveSessionRow {
  id: number;
  siteId: number;
  siteName: string;
  startedAt: Date;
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
  unpaidFineCount(vehicleId: number): Promise<number>;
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
      const result = await sql<{ id: string; site_id: string; name: string; started_at: Date }>`
        SELECT ps.id::text AS id, s.id::text AS site_id, s.name, ps.started_at
        FROM parking_sessions ps JOIN parking_sites s ON s.id = ps.site_id
        WHERE ps.vehicle_id = ${vehicleId} AND ps.status = 'ACTIVE'
        ORDER BY ps.started_at`.execute(db);
      return result.rows.map((r) => ({
        id: Number(r.id),
        siteId: Number(r.site_id),
        siteName: r.name,
        startedAt: r.started_at,
      }));
    },

    async unpaidFineCount(vehicleId) {
      const result = await sql<{ n: string }>`
        SELECT count(*) AS n FROM fines WHERE vehicle_id = ${vehicleId} AND status = 'ISSUED'`.execute(
        db,
      );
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
