import { type Kysely, sql } from "kysely";

// Parking sessions: the driver starts one at a paid site and stops it; the fee comes from computeFee.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE parking_sessions (
      id         bigserial PRIMARY KEY,
      user_id    bigint NOT NULL REFERENCES users (id),
      vehicle_id bigint NOT NULL REFERENCES vehicles (id),
      site_id    bigint NOT NULL REFERENCES parking_sites (id),
      started_at timestamptz NOT NULL,
      stopped_at timestamptz,
      status     text NOT NULL CHECK (status IN ('ACTIVE', 'COMPLETED')),
      -- final fee; NULL while the session is active
      fee_uah    numeric(10, 2) CHECK (fee_uah IS NULL OR fee_uah >= 0),
      CHECK ((status = 'ACTIVE') = (stopped_at IS NULL)),
      CHECK (stopped_at IS NULL OR stopped_at >= started_at)
    )
  `.execute(db);
  // A car cannot be parked twice at once: the database refuses a second ACTIVE session.
  await sql`
    CREATE UNIQUE INDEX parking_sessions_one_active_per_vehicle_ix
      ON parking_sessions (vehicle_id) WHERE status = 'ACTIVE'
  `.execute(db);
  await sql`CREATE INDEX parking_sessions_user_ix ON parking_sessions (user_id, started_at DESC)`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS parking_sessions`.execute(db);
}
