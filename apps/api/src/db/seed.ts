// CLI: `pnpm db:seed` loads tariffs, zones, holidays, parking sites, candidates and demo occupancy.
// Safe to run repeatedly; see seeding.ts.
import { loadEnv } from "../env.js";
import { createDb } from "./client.js";
import { runSeed } from "./seeding.js";

const db = createDb(loadEnv().DATABASE_URL);
try {
  const summary = await runSeed(db);
  console.log(
    [
      `tariffs: ${summary.tariffs}, tariff zones: ${summary.zones}, holidays: ${summary.holidays}`,
      `sites: ${summary.sites.real} official + ${summary.sites.osm} OSM` +
        (summary.sites.removedByOverride
          ? ` (${summary.sites.removedByOverride} OSM removed by data/sites.real.geojson)`
          : ""),
      `exclusions: ${summary.exclusions}, candidates: ${summary.candidates}`,
      `occupancy rows (DEMO data): ${summary.occupancyRows}`,
      `done in ${(summary.ms / 1000).toFixed(1)} s`,
    ].join("\n"),
  );
} catch (error) {
  console.error("Seeding failed:", error);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
