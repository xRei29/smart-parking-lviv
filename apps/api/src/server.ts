import { buildApp } from "./app.js";
import { createDb, pingDb } from "./db/client.js";
import { loadEnv } from "./env.js";
import { PhotonGeocoder } from "./modules/geocode/photon.js";
import { createGeocodeService } from "./modules/geocode/service.js";
import { createSitesRepo } from "./modules/sites/repo.js";
import { createSitesService } from "./modules/sites/service.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);

const app = await buildApp({
  corsOrigins: env.CORS_ORIGINS,
  checkDb: () => pingDb(db),
  sites: createSitesService(createSitesRepo(db)),
  geocode: createGeocodeService(new PhotonGeocoder(env.PHOTON_URL)),
  logger: true,
});

async function shutdown(): Promise<void> {
  await app.close();
  await db.destroy();
}
process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));

await app.listen({ port: env.API_PORT, host: "0.0.0.0" });
