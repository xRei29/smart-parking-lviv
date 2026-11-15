import { type Kysely, sql } from "kysely";

// Saved cards ("remember my card") and the automatic payment after a session. Only what the
// payment provider gives us is kept: an opaque token, the brand and the last 4 digits.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE saved_cards (
      id         bigserial PRIMARY KEY,
      user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      token      text NOT NULL,
      brand      text NOT NULL CHECK (brand IN ('visa', 'mastercard', 'other')),
      last4      text NOT NULL CHECK (last4 ~ '^[0-9]{4}$'),
      is_default boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      -- the same card is saved once
      CONSTRAINT saved_cards_card_uq UNIQUE (user_id, brand, last4)
    )
  `.execute(db);
  await sql`CREATE INDEX saved_cards_user_ix ON saved_cards (user_id)`.execute(db);
  await sql`ALTER TABLE users ADD COLUMN autopay boolean NOT NULL DEFAULT false`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE users DROP COLUMN IF EXISTS autopay`.execute(db);
  await sql`DROP TABLE IF EXISTS saved_cards`.execute(db);
}
