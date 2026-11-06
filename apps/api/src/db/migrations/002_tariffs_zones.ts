import { type Kysely, sql } from "kysely";

// Tariffs, tariff zones (I..V + tourist) and public holidays.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE tariffs (
      id               serial PRIMARY KEY,
      code             text NOT NULL UNIQUE,
      name             text NOT NULL,
      rate_uah_per_hour numeric(8, 2) NOT NULL CHECK (rate_uah_per_hour >= 0),
      billing_step_min integer NOT NULL DEFAULT 15 CHECK (billing_step_min > 0),
      -- [{ "days": [1..7], "from": "08:00", "to": "20:00" }], local time Europe/Kyiv
      paid_windows     jsonb NOT NULL,
      max_stay_min     integer CHECK (max_stay_min IS NULL OR max_stay_min > 0)
    )
  `.execute(db);

  await sql`
    CREATE TABLE tariff_zones (
      id         serial PRIMARY KEY,
      code       text NOT NULL UNIQUE,
      name       text NOT NULL,
      short_name text NOT NULL,
      color      text NOT NULL,
      sort_order integer NOT NULL,
      tariff_id  integer NOT NULL REFERENCES tariffs (id)
    )
  `.execute(db);

  await sql`
    CREATE TABLE holidays (
      date date PRIMARY KEY,
      name text NOT NULL
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS holidays`.execute(db);
  await sql`DROP TABLE IF EXISTS tariff_zones`.execute(db);
  await sql`DROP TABLE IF EXISTS tariffs`.execute(db);
}
