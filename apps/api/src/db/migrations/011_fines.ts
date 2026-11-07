import { type Kysely, sql } from "kysely";

// Fines written by inspectors, and a safeguard for vehicles that have no owner yet.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE fines (
      id           bigserial PRIMARY KEY,
      vehicle_id   bigint NOT NULL REFERENCES vehicles (id),
      inspector_id bigint NOT NULL REFERENCES users (id),
      site_id      bigint NOT NULL REFERENCES parking_sites (id),
      issued_at    timestamptz NOT NULL,
      due_at       timestamptz NOT NULL,
      -- the full amount; the discount for a quick payment is applied when paying
      amount_uah   numeric(10, 2) NOT NULL CHECK (amount_uah > 0),
      status       text NOT NULL CHECK (status IN ('ISSUED', 'PAID')),
      note         text,
      CHECK (due_at > issued_at)
    )
  `.execute(db);
  await sql`CREATE INDEX fines_vehicle_ix ON fines (vehicle_id, issued_at DESC)`.execute(db);

  // A plate fined before its owner registered it has a vehicle without an owner. Whoever
  // registers it first becomes the OWNER; this index makes sure there is only one.
  await sql`
    CREATE UNIQUE INDEX user_vehicles_one_owner_ix ON user_vehicles (vehicle_id) WHERE role = 'OWNER'
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX IF EXISTS user_vehicles_one_owner_ix`.execute(db);
  await sql`DROP TABLE IF EXISTS fines`.execute(db);
}
