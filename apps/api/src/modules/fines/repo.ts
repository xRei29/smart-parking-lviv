import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface MyFineRow {
  id: number;
  plateEnc: string;
  siteId: number;
  siteName: string;
  issuedAt: Date;
  dueAt: Date;
  amountUah: number;
  status: "ISSUED" | "PAID";
  note: string | null;
}

export interface FinesRepo {
  /** Fines of the vehicles the user owns, newest first. */
  listForUser(userId: number): Promise<MyFineRow[]>;
}

export function createFinesRepo(db: Kysely<Database>): FinesRepo {
  return {
    async listForUser(userId) {
      const result = await sql<{
        id: string;
        plate_enc: string;
        site_id: string;
        site_name: string;
        issued_at: Date;
        due_at: Date;
        amount: string;
        status: "ISSUED" | "PAID";
        note: string | null;
      }>`
        SELECT f.id::text AS id, v.plate_enc, s.id::text AS site_id, s.name AS site_name,
               f.issued_at, f.due_at, f.amount_uah AS amount, f.status, f.note
        FROM fines f
        JOIN vehicles v ON v.id = f.vehicle_id
        JOIN user_vehicles uv ON uv.vehicle_id = f.vehicle_id AND uv.user_id = ${userId}
        JOIN parking_sites s ON s.id = f.site_id
        ORDER BY f.issued_at DESC, f.id DESC`.execute(db);
      return result.rows.map((r) => ({
        id: Number(r.id),
        plateEnc: r.plate_enc,
        siteId: Number(r.site_id),
        siteName: r.site_name,
        issuedAt: r.issued_at,
        dueAt: r.due_at,
        amountUah: Number(r.amount),
        status: r.status,
        note: r.note,
      }));
    },
  };
}
