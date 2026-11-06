import { type Kysely, sql } from "kysely";

// DEMO data: simulated occupancy by hour and day type (the city publishes no live occupancy).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE occupancy_profiles (
      site_id   bigint NOT NULL REFERENCES parking_sites (id) ON DELETE CASCADE,
      day_type  text NOT NULL CHECK (day_type IN ('weekday', 'saturday', 'sunday_holiday')),
      hour      smallint NOT NULL CHECK (hour BETWEEN 0 AND 23),
      occupancy numeric(4, 3) NOT NULL CHECK (occupancy BETWEEN 0 AND 1),
      PRIMARY KEY (site_id, day_type, hour)
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS occupancy_profiles`.execute(db);
}
