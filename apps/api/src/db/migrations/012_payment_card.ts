import { type Kysely, sql } from "kysely";

// Which card paid (brand and the last 4 digits only: card numbers are never stored or received).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE payments ADD COLUMN card_brand text, ADD COLUMN card_last4 text`.execute(
    db,
  );
  await sql`
    ALTER TABLE payments ADD CONSTRAINT payments_card_last4_ck
      CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$')
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_card_last4_ck`.execute(db);
  await sql`ALTER TABLE payments DROP COLUMN IF EXISTS card_brand, DROP COLUMN IF EXISTS card_last4`.execute(
    db,
  );
}
