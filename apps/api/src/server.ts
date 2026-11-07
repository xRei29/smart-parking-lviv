import { buildApp } from "./app.js";
import { createDb, pingDb } from "./db/client.js";
import { loadEnv } from "./env.js";
import { PhotonGeocoder } from "./modules/geocode/photon.js";
import { createGeocodeService } from "./modules/geocode/service.js";
import { HaversineProvider } from "@smart-parking/domain";
import { FallbackDistanceProvider } from "./modules/plans/distance/fallback.js";
import { OsrmProvider } from "./modules/plans/distance/osrm.js";
import { createPlansRepo } from "./modules/plans/repo.js";
import { createPlansService } from "./modules/plans/service.js";
import { createSitesRepo } from "./modules/sites/repo.js";
import { createSitesService } from "./modules/sites/service.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);

// One OSRM client for the whole process (it remembers outages); a fresh fallback wrapper per request.
const osrm = new OsrmProvider({ footUrl: env.OSRM_FOOT_URL, carUrl: env.OSRM_CAR_URL });

const app = await buildApp({
  corsOrigins: env.CORS_ORIGINS,
  checkDb: () => pingDb(db),
  sites: createSitesService(createSitesRepo(db)),
  geocode: createGeocodeService(new PhotonGeocoder(env.PHOTON_URL)),
  plans: createPlansService({
    repo: createPlansRepo(db),
    createDistance: () => new FallbackDistanceProvider(osrm, new HaversineProvider()),
  }),
  logger: true,
});

async function shutdown(): Promise<void> {
  await app.close();
  await db.destroy();
}
process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));

await app.listen({ port: env.API_PORT, host: "0.0.0.0" });
