import type { Migration } from "kysely/migration";
import * as m001 from "./001_enable_postgis.js";
import * as m002 from "./002_tariffs_zones.js";
import * as m003 from "./003_parking_sites.js";
import * as m004 from "./004_parking_candidates.js";
import * as m005 from "./005_occupancy_profiles.js";
import * as m006 from "./006_plan_requests.js";

/**
 * All migrations, listed explicitly and applied in key order.
 * New migration = new file + one new line here.
 */
export const migrations: Record<string, Migration> = {
  "001_enable_postgis": m001,
  "002_tariffs_zones": m002,
  "003_parking_sites": m003,
  "004_parking_candidates": m004,
  "005_occupancy_profiles": m005,
  "006_plan_requests": m006,
};
