import { type Kysely, sql } from "kysely";

// Vehicles. The plate is stored encrypted (plate_enc) and as an HMAC hash (plate_hash) for lookups.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE vehicles (
      id         bigserial PRIMARY KEY,
      plate_hash text NOT NULL UNIQUE,
      plate_enc  text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE user_vehicles (
      user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      vehicle_id bigint NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
      -- SHARED_DRIVER exists in the schema, but the MVP has no interface for it
      role       text NOT NULL CHECK (role IN ('OWNER', 'SHARED_DRIVER')),
      -- the car the driver parks with now
      is_active  boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, vehicle_id)
    )
  `.execute(db);
  // At most one active vehicle per user.
  await sql`
    CREATE UNIQUE INDEX user_vehicles_one_active_ix ON user_vehicles (user_id) WHERE is_active
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS user_vehicles`.execute(db);
  await sql`DROP TABLE IF EXISTS vehicles`.execute(db);
}
