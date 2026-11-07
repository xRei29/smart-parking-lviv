import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface VehicleRow {
  id: number;
  plateEnc: string;
  role: "OWNER" | "SHARED_DRIVER";
  active: boolean;
}

/** `taken`: the plate belongs to someone else; `duplicate`: it is already in this garage. */
export type AddResult =
  { status: "created"; vehicle: VehicleRow } | { status: "taken" } | { status: "duplicate" };

export interface VehiclesRepo {
  list(userId: number): Promise<VehicleRow[]>;
  /** Registers the plate for the user; the user's first vehicle becomes the active one. */
  add(userId: number, plateHash: string, plateEnc: string): Promise<AddResult>;
  /** Makes one of the user's vehicles active; false if the user does not have it. */
  setActive(userId: number, vehicleId: number): Promise<boolean>;
}

interface RawVehicle {
  id: string;
  plate_enc: string;
  role: "OWNER" | "SHARED_DRIVER";
  is_active: boolean;
}

const toVehicle = (r: RawVehicle): VehicleRow => ({
  id: Number(r.id),
  plateEnc: r.plate_enc,
  role: r.role,
  active: r.is_active,
});

export function createVehiclesRepo(db: Kysely<Database>): VehiclesRepo {
  return {
    async list(userId) {
      const result = await sql<RawVehicle>`
        SELECT v.id::text AS id, v.plate_enc, uv.role, uv.is_active
        FROM user_vehicles uv JOIN vehicles v ON v.id = uv.vehicle_id
        WHERE uv.user_id = ${userId}
        ORDER BY uv.created_at, v.id`.execute(db);
      return result.rows.map(toVehicle);
    },

    async add(userId, plateHash, plateEnc) {
      return db.transaction().execute(async (trx): Promise<AddResult> => {
        // The UNIQUE plate_hash decides races: only one of two parallel requests inserts the row.
        const inserted = await sql<{ id: string }>`
          INSERT INTO vehicles (plate_hash, plate_enc) VALUES (${plateHash}, ${plateEnc})
          ON CONFLICT (plate_hash) DO NOTHING RETURNING id::text AS id`.execute(trx);
        let vehicleId = inserted.rows[0]?.id;
        if (!vehicleId) {
          const existing = await sql<{ id: string; owner: string | null }>`
            SELECT v.id::text AS id,
                   (SELECT uv.user_id::text FROM user_vehicles uv
                    WHERE uv.vehicle_id = v.id AND uv.role = 'OWNER') AS owner
            FROM vehicles v WHERE v.plate_hash = ${plateHash}`.execute(trx);
          const row = existing.rows[0]!;
          if (row.owner !== null) {
            return { status: Number(row.owner) === userId ? "duplicate" : "taken" };
          }
          // No owner yet: an inspector fined this plate before anyone registered it.
          // The first driver who registers it becomes its owner.
          vehicleId = row.id;
        }
        let linked;
        try {
          linked = await sql<RawVehicle>`
            INSERT INTO user_vehicles (user_id, vehicle_id, role, is_active)
            VALUES (${userId}, ${vehicleId}, 'OWNER',
                    NOT EXISTS (SELECT 1 FROM user_vehicles WHERE user_id = ${userId}))
            RETURNING vehicle_id::text AS id, ${plateEnc}::text AS plate_enc, role, is_active`.execute(
            trx,
          );
        } catch (error) {
          // Two drivers claimed the same unowned plate at once: the unique OWNER index lets one win.
          if ((error as { code?: string }).code === "23505") return { status: "taken" };
          throw error;
        }
        return { status: "created", vehicle: toVehicle(linked.rows[0]!) };
      });
    },

    async setActive(userId, vehicleId) {
      return db.transaction().execute(async (trx) => {
        const owned = await sql`
          SELECT 1 FROM user_vehicles WHERE user_id = ${userId} AND vehicle_id = ${vehicleId}`.execute(
          trx,
        );
        if (owned.rows.length === 0) return false;
        await sql`UPDATE user_vehicles SET is_active = false WHERE user_id = ${userId}`.execute(
          trx,
        );
        await sql`
          UPDATE user_vehicles SET is_active = true
          WHERE user_id = ${userId} AND vehicle_id = ${vehicleId}`.execute(trx);
        return true;
      });
    },
  };
}
