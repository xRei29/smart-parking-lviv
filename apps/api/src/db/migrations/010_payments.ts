import { type Kysely, sql } from "kysely";

// Payments with idempotency: the same request can be repeated without charging twice.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE payments (
      id              bigserial PRIMARY KEY,
      user_id         bigint NOT NULL REFERENCES users (id),
      target_type     text NOT NULL CHECK (target_type IN ('session', 'fine')),
      target_id       bigint NOT NULL,
      -- always taken from the server (session fee), never from the client
      amount_uah      numeric(10, 2) NOT NULL CHECK (amount_uah > 0),
      status          text NOT NULL CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED')),
      idempotency_key text NOT NULL,
      -- hash of the request body: the same key with a different body is an error
      request_hash    text NOT NULL,
      provider_ref    text,
      failure_reason  text,
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT payments_idempotency_uq UNIQUE (user_id, idempotency_key)
    )
  `.execute(db);
  // A target is paid at most once, whatever keys are used: a second attempt is possible
  // only after the first one failed.
  await sql`
    CREATE UNIQUE INDEX payments_one_live_per_target_ix
      ON payments (target_type, target_id) WHERE status IN ('PENDING', 'SUCCEEDED')
  `.execute(db);
  await sql`CREATE INDEX payments_user_ix ON payments (user_id, created_at DESC)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS payments`.execute(db);
}
