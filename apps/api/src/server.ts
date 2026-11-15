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
import { createAuditRepo, createAuditService } from "./modules/audit/audit.js";
import { createTwoFactorService } from "./modules/auth/twoFactor.js";
import { createAnalyticsRepo } from "./modules/analytics/repo.js";
import { createAnalyticsService } from "./modules/analytics/service.js";
import { createNotificationsRepo } from "./modules/notifications/repo.js";
import { createNotificationsService } from "./modules/notifications/service.js";
import { createOrdersRepo } from "./modules/orders/repo.js";
import { createOrdersService } from "./modules/orders/service.js";
import { createCardsRepo } from "./modules/cards/repo.js";
import { createCardsService } from "./modules/cards/service.js";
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
const ordersRepo = createOrdersRepo(db);
// The sessions and the orders need each other: a list of sessions first adds paid time that was
// not added yet, and an order is priced with the same rules as a quote.
const sessions = createSessionsService({
  repo: sessionsRepo,
  protector,
  beforeList: (userId) => orders.reconcile(userId),
});
const orders = createOrdersService({
  repo: ordersRepo,
  sessionsRepo,
  quote: (input) => sessions.quote(input),
});
const cards = createCardsService({ repo: createCardsRepo(db) });
const authRepo = createAuthRepo(db);
const twoFactor = createTwoFactorService({ repo: authRepo, protector });
const audit = createAuditService(createAuditRepo(db));
const analytics = createAnalyticsService({ repo: createAnalyticsRepo(db) });
const notifications = createNotificationsService({ repo: createNotificationsRepo(db) });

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
    repo: authRepo,
    protector,
    jwtSecret: env.JWT_SECRET,
  }),
  vehicles: createVehiclesService({ repo: createVehiclesRepo(db), protector }),
  sessions: sessions,
  orders,
  cards,
  twoFactor,
  audit,
  analytics,
  notifications,
  payments: createPaymentsService({
    repo: createPaymentsRepo(db),
    gateway: new FakePaymentGateway(),
    cards,
    orders,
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
