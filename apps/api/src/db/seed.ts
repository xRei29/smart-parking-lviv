// CLI: `pnpm db:seed` loads tariffs, zones, holidays, parking sites, candidates and demo occupancy.
// Safe to run repeatedly; see seeding.ts.
import { loadEnv } from "../env.js";
import { createAuthRepo } from "../modules/auth/repo.js";
import { seedDemoUsers } from "../modules/auth/seedUsers.js";
import { DataProtector } from "../security/crypto.js";
import { createDb } from "./client.js";
import { runSeed } from "./seeding.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const summary = await runSeed(db);
  const demoUsers = await seedDemoUsers(
    createAuthRepo(db),
    new DataProtector(env.ENCRYPTION_KEY, env.SERVER_SECRET),
    { inspector: env.DEMO_INSPECTOR_PASSWORD, admin: env.DEMO_ADMIN_PASSWORD },
  );
  console.log(
    [
      `tariffs: ${summary.tariffs}, tariff zones: ${summary.zones}, holidays: ${summary.holidays}`,
      `sites: ${summary.sites.real} official + ${summary.sites.osm} OSM` +
        (summary.sites.removedByOverride
          ? ` (${summary.sites.removedByOverride} OSM removed by data/sites.real.geojson)`
          : ""),
      `exclusions: ${summary.exclusions}, candidates: ${summary.candidates}`,
      `occupancy rows (DEMO data): ${summary.occupancyRows}`,
      `demo accounts: ${demoUsers.join(", ")}`,
      `done in ${(summary.ms / 1000).toFixed(1)} s`,
    ].join("\n"),
  );
} catch (error) {
  console.error("Seeding failed:", error);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
