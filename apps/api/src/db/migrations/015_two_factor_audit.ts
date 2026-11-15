import { type Kysely, sql } from "kysely";

// Two-factor sign-in for the staff (TOTP, RFC 6238) and the audit log.
// The TOTP secret is stored encrypted; recovery codes only as hashes.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE users
      ADD COLUMN totp_secret_enc text,
      ADD COLUMN totp_enabled boolean NOT NULL DEFAULT false
  `.execute(db);

  await sql`
    CREATE TABLE recovery_codes (
      id        bigserial PRIMARY KEY,
      user_id   bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      code_hash text NOT NULL,
      used_at   timestamptz,
      CONSTRAINT recovery_codes_uq UNIQUE (user_id, code_hash)
    )
  `.execute(db);

  await sql`
    CREATE TABLE audit_log (
      id         bigserial PRIMARY KEY,
      actor_id   bigint REFERENCES users (id) ON DELETE SET NULL,
      actor_role text,
      action     text NOT NULL,
      target     text,
      detail     jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX audit_log_created_ix ON audit_log (created_at DESC, id DESC)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS audit_log`.execute(db);
  await sql`DROP TABLE IF EXISTS recovery_codes`.execute(db);
  await sql`ALTER TABLE users DROP COLUMN IF EXISTS totp_enabled, DROP COLUMN IF EXISTS totp_secret_enc`.execute(
    db,
  );
}
