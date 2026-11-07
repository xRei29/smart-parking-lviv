import { type Kysely, sql } from "kysely";

// Users (demo accounts for now) and refresh tokens. Personal data is stored encrypted (AES-256-GCM).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE users (
      id            bigserial PRIMARY KEY,
      -- demo login handle: "driver", "inspector", "admin"
      login         text NOT NULL UNIQUE,
      role          text NOT NULL CHECK (role IN ('driver', 'inspector', 'admin')),
      name_enc      text NOT NULL,
      phone_enc     text,
      -- reserved for the real Diia sign-in; unused in the demo
      diia_sub      text UNIQUE,
      -- argon2 hash; NULL = no password needed (the demo driver)
      password_hash text,
      created_at    timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE refresh_tokens (
      id         bigserial PRIMARY KEY,
      user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      -- only the SHA-256 of the token is stored, never the token itself
      token_hash text NOT NULL UNIQUE,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX refresh_tokens_user_ix ON refresh_tokens (user_id)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS refresh_tokens`.execute(db);
  await sql`DROP TABLE IF EXISTS users`.execute(db);
}
