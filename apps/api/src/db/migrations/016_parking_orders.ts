import { type Kysely, sql } from "kysely";

// Prepaid parking: the driver chooses how long, pays, and only then the session is active until
// `paid_until`. An order is what the driver buys (a new session or more time for a running one).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE parking_orders (
      id          bigserial PRIMARY KEY,
      user_id     bigint NOT NULL REFERENCES users (id),
      vehicle_id  bigint NOT NULL REFERENCES vehicles (id),
      site_id     bigint NOT NULL REFERENCES parking_sites (id),
      -- set for an extension of a running session, empty for a new one until it is paid
      session_id  bigint REFERENCES parking_sessions (id),
      duration_min integer NOT NULL CHECK (duration_min > 0),
      -- decided by the server when the order is made, and fixed until it expires
      amount_uah  numeric(10, 2) NOT NULL CHECK (amount_uah > 0),
      status      text NOT NULL CHECK (status IN ('PENDING', 'PAID', 'CANCELLED')),
      expires_at  timestamptz NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      paid_at     timestamptz,
      -- when the paid time was added to a session (empty = still to be done)
      applied_at  timestamptz
    )
  `.execute(db);
  await sql`CREATE INDEX parking_orders_user_ix ON parking_orders (user_id, created_at DESC)`.execute(
    db,
  );

  await sql`ALTER TABLE parking_sessions ADD COLUMN paid_until timestamptz`.execute(db);
  // Sessions of the old "pay afterwards" model are finished: they have nothing paid in advance.
  await sql`
    UPDATE parking_sessions
    SET status = 'COMPLETED', stopped_at = GREATEST(started_at, now()), fee_uah = COALESCE(fee_uah, 0)
    WHERE status = 'ACTIVE'`.execute(db);

  await sql`ALTER TABLE payments DROP CONSTRAINT payments_target_type_check`.execute(db);
  await sql`
    ALTER TABLE payments ADD CONSTRAINT payments_target_type_check
      CHECK (target_type IN ('session', 'fine', 'order'))`.execute(db);

  await sql`ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check`.execute(db);
  await sql`
    ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
      CHECK (kind IN ('stay_limit', 'long_stay', 'autopay_paid', 'expiring', 'expired'))`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DELETE FROM notifications WHERE kind IN ('expiring', 'expired')`.execute(db);
  await sql`ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check`.execute(db);
  await sql`
    ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
      CHECK (kind IN ('stay_limit', 'long_stay', 'autopay_paid'))`.execute(db);
  await sql`DELETE FROM payments WHERE target_type = 'order'`.execute(db);
  await sql`ALTER TABLE payments DROP CONSTRAINT payments_target_type_check`.execute(db);
  await sql`
    ALTER TABLE payments ADD CONSTRAINT payments_target_type_check
      CHECK (target_type IN ('session', 'fine'))`.execute(db);
  await sql`ALTER TABLE parking_sessions DROP COLUMN IF EXISTS paid_until`.execute(db);
  await sql`DROP TABLE IF EXISTS parking_orders`.execute(db);
}
