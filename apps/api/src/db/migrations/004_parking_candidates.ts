import { type Kysely, sql } from "kysely";

// Candidate points where a car can be parked: the optimizer works with these, not with whole sites.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE parking_candidates (
      id             bigserial PRIMARY KEY,
      site_id        bigint NOT NULL REFERENCES parking_sites (id) ON DELETE CASCADE,
      seq            integer NOT NULL,
      geom           geometry(Point, 4326) NOT NULL,
      -- how many of the site's places this point stands for (the shares of a site sum to its capacity)
      capacity_share numeric(10, 3) NOT NULL,
      UNIQUE (site_id, seq)
    )
  `.execute(db);
  await sql`CREATE INDEX parking_candidates_geom_gix ON parking_candidates USING GIST (geom)`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS parking_candidates`.execute(db);
}
