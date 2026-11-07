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
import { createAdminRepo } from "./modules/admin/repo.js";
import { createAdminService } from "./modules/admin/service.js";
import { createFinesRepo } from "./modules/fines/repo.js";
import { createFinesService } from "./modules/fines/service.js";
import { createInspectorRepo } from "./modules/inspector/repo.js";
import { createInspectorService } from "./modules/inspector/service.js";
import { createAuthRepo } from "./modules/auth/repo.js";
import { createAuthService } from "./modules/auth/service.js";
import { FakePaymentGateway } from "./modules/payments/gateway.js";
import { createPaymentsRepo } from "./modules/payments/repo.js";
import { createPaymentsService } from "./modules/payments/service.js";
import { createSessionsRepo } from "./modules/sessions/repo.js";
import { createSessionsService } from "./modules/sessions/service.js";
import { createVehiclesRepo } from "./modules/vehicles/repo.js";
import { createVehiclesService } from "./modules/vehicles/service.js";
import { DataProtector } from "./security/crypto.js";
import { createSitesRepo } from "./modules/sites/repo.js";
import { createSitesService } from "./modules/sites/service.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);

// One OSRM client for the whole process (it remembers outages); a fresh fallback wrapper per request.
const osrm = new OsrmProvider({ footUrl: env.OSRM_FOOT_URL, carUrl: env.OSRM_CAR_URL });

const protector = new DataProtector(env.ENCRYPTION_KEY, env.SERVER_SECRET);
const sessionsRepo = createSessionsRepo(db);

const app = await buildApp({
  corsOrigins: env.CORS_ORIGINS,
  checkDb: () => pingDb(db),
  sites: createSitesService(createSitesRepo(db)),
  geocode: createGeocodeService(new PhotonGeocoder(env.PHOTON_URL)),
  plans: createPlansService({
    repo: createPlansRepo(db),
    createDistance: () => new FallbackDistanceProvider(osrm, new HaversineProvider()),
  }),
  auth: createAuthService({
    repo: createAuthRepo(db),
    protector,
    jwtSecret: env.JWT_SECRET,
  }),
  vehicles: createVehiclesService({ repo: createVehiclesRepo(db), protector }),
  sessions: createSessionsService({ repo: sessionsRepo, protector }),
  payments: createPaymentsService({
    repo: createPaymentsRepo(db),
    gateway: new FakePaymentGateway(),
  }),
  admin: createAdminService(createAdminRepo(db)),
  inspector: createInspectorService({
    repo: createInspectorRepo(db),
    protector,
    findSite: (id) => sessionsRepo.findSite(id),
    holidays: () => sessionsRepo.holidays(),
  }),
  fines: createFinesService({ repo: createFinesRepo(db), protector }),
  plansRateLimitPerMin: env.PLANS_RATE_LIMIT_PER_MIN,
  secureCookies: env.NODE_ENV === "production",
  logger: true,
});

async function shutdown(): Promise<void> {
  await app.close();
  await db.destroy();
}
process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));

await app.listen({ port: env.API_PORT, host: "0.0.0.0" });
