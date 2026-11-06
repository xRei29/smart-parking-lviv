import type { Migration } from "kysely/migration";
import * as m001 from "./001_enable_postgis.js";

/**
 * All migrations, listed explicitly and applied in key order.
 * New migration = new file + one new line here.
 */
export const migrations: Record<string, Migration> = {
  "001_enable_postgis": m001,
};
