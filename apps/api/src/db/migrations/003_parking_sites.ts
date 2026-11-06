import { type Kysely, sql } from "kysely";

// Parking sites (official lots and OSM supplement) and excluded stretches of street sites.
// Geometries are SRID 4326; lengths and areas are computed through ::geography.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE parking_sites (
      id                  bigserial PRIMARY KEY,
      code                text NOT NULL UNIQUE,
      source              text NOT NULL CHECK (source IN ('real', 'osm')),
      external_id         text,
      osm_id              text,
      slug                text,
      name                text NOT NULL,
      address             text,
      sector              text,
      kind                text NOT NULL
        CHECK (kind IN ('street', 'lot', 'multi_storey', 'underground', 'point')),
      geom                geometry(Geometry, 4326) NOT NULL,
      centroid            geometry(Point, 4326) NOT NULL,
      capacity            integer NOT NULL CHECK (capacity >= 0),
      capacity_disabled   integer NOT NULL DEFAULT 0 CHECK (capacity_disabled >= 0),
      -- where the number of places for people with disabilities comes from
      source_disabled     text NOT NULL CHECK (source_disabled IN ('official', 'osm', 'modelled')),
      -- where the capacity comes from: official data, an OSM tag, or our estimate
      quality             text NOT NULL CHECK (quality IN ('official', 'tagged', 'estimated')),
      -- NULL = free parking (outside the tariff zones)
      tariff_zone_id      integer REFERENCES tariff_zones (id),
      ev_places           integer NOT NULL DEFAULT 0,
      disabled_geo        jsonb NOT NULL DEFAULT '[]',
      schedule_text       text,
      fee                 boolean,
      orientation         text,
      effective_length_m  numeric(10, 1),
      area_m2             numeric(12, 0),
      is_demo             boolean NOT NULL DEFAULT false,
      created_at          timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX parking_sites_geom_gix ON parking_sites USING GIST (geom)`.execute(db);
  await sql`CREATE INDEX parking_sites_centroid_gix ON parking_sites USING GIST (centroid)`.execute(
    db,
  );
  await sql`CREATE INDEX parking_sites_zone_idx ON parking_sites (tariff_zone_id)`.execute(db);

  await sql`
    CREATE TABLE zone_exclusions (
      id      bigserial PRIMARY KEY,
      site_id bigint NOT NULL REFERENCES parking_sites (id) ON DELETE CASCADE,
      geom    geometry(LineString, 4326) NOT NULL,
      reason  text NOT NULL
    )
  `.execute(db);
  await sql`CREATE INDEX zone_exclusions_geom_gix ON zone_exclusions USING GIST (geom)`.execute(db);
  await sql`CREATE INDEX zone_exclusions_site_idx ON zone_exclusions (site_id)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS zone_exclusions`.execute(db);
  await sql`DROP TABLE IF EXISTS parking_sites`.execute(db);
}
