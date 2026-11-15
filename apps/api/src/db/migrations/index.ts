import type { Migration } from "kysely/migration";
import * as m001 from "./001_enable_postgis.js";
import * as m002 from "./002_tariffs_zones.js";
import * as m003 from "./003_parking_sites.js";
import * as m004 from "./004_parking_candidates.js";
import * as m005 from "./005_occupancy_profiles.js";
import * as m006 from "./006_plan_requests.js";
import * as m007 from "./007_users_auth.js";
import * as m008 from "./008_vehicles.js";
import * as m009 from "./009_parking_sessions.js";
import * as m010 from "./010_payments.js";
import * as m011 from "./011_fines.js";
import * as m012 from "./012_payment_card.js";
import * as m013 from "./013_saved_cards.js";
import * as m014 from "./014_notifications.js";
import * as m015 from "./015_two_factor_audit.js";
import * as m016 from "./016_parking_orders.js";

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
  "007_users_auth": m007,
  "008_vehicles": m008,
  "009_parking_sessions": m009,
  "010_payments": m010,
  "011_fines": m011,
  "012_payment_card": m012,
  "013_saved_cards": m013,
  "014_notifications": m014,
  "015_two_factor_audit": m015,
  "016_parking_orders": m016,
};
