import { type Kysely, sql } from "kysely";

// In-app notifications (the bell). E-mail and push are stand-ins: the rows are what a real
// channel would send. One row per (kind, session), so a reminder is never created twice.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE notifications (
      id         bigserial PRIMARY KEY,
      user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      kind       text NOT NULL CHECK (kind IN ('stay_limit', 'long_stay', 'autopay_paid')),
      session_id bigint REFERENCES parking_sessions (id) ON DELETE CASCADE,
      data       jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now(),
      read_at    timestamptz,
      CONSTRAINT notifications_once_per_session_uq UNIQUE (kind, session_id)
    )
  `.execute(db);
  await sql`CREATE INDEX notifications_user_ix ON notifications (user_id, created_at DESC)`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS notifications`.execute(db);
}
