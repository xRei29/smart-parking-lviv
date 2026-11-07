import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { registerErrorHandlers } from "./errors.js";
import { registerAdminRoutes } from "./modules/admin/routes.js";
import type { AdminService } from "./modules/admin/service.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import type { AuthService } from "./modules/auth/service.js";
import { registerGeocodeRoutes } from "./modules/geocode/routes.js";
import type { GeocodeService } from "./modules/geocode/service.js";
import { registerPlansRoutes } from "./modules/plans/routes.js";
import type { PlansService } from "./modules/plans/service.js";
import { registerFinesRoutes } from "./modules/fines/routes.js";
import type { FinesService } from "./modules/fines/service.js";
import { registerInspectorRoutes } from "./modules/inspector/routes.js";
import type { InspectorService } from "./modules/inspector/service.js";
import { registerPaymentsRoutes } from "./modules/payments/routes.js";
import type { PaymentsService } from "./modules/payments/service.js";
import { registerSessionsRoutes } from "./modules/sessions/routes.js";
import type { SessionsService } from "./modules/sessions/service.js";
import { registerVehiclesRoutes } from "./modules/vehicles/routes.js";
import type { VehiclesService } from "./modules/vehicles/service.js";
import { registerSitesRoutes } from "./modules/sites/routes.js";
import type { SitesService } from "./modules/sites/service.js";

export interface AppDeps {
  corsOrigins: string[];
  /** Resolves when the database is reachable, rejects otherwise. */
  checkDb: () => Promise<void>;
  /** Parking sites and tariff zones; omitted in tests that only need /health. */
  sites?: SitesService;
  /** Address search; omitted in tests that do not need it. */
  geocode?: GeocodeService;
  /** Parking optimizer; omitted in tests that do not need it. */
  plans?: PlansService;
  /** Requests per minute and IP for POST /plans (default 30). */
  plansRateLimitPerMin?: number;
  /** Tariffs, holidays and statistics for the administrator; needs `auth`. */
  admin?: AdminService;
  /** Plate check and fines for inspectors; needs `auth`. */
  inspector?: InspectorService;
  /** The driver's fines (paid through `payments`); needs `auth` and `payments`. */
  fines?: FinesService;
  /** Payments with idempotency; needs `auth`. */
  payments?: PaymentsService;
  /** Parking sessions and quotes; needs `auth`. */
  sessions?: SessionsService;
  /** Garage of the driver; needs `auth`. */
  vehicles?: VehiclesService;
  /** Sign-in, tokens and /me; omitted in tests that do not need it. */
  auth?: AuthService;
  /** Mark cookies Secure (production, HTTPS). */
  secureCookies?: boolean;
  logger?: boolean;
}

/** Builds the Fastify app without starting it, so tests can call it via `app.inject`. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });

  registerErrorHandlers(app);
  await app.register(cors, { origin: deps.corsOrigins, credentials: true });
  // Limits are switched on per route (`config.rateLimit`): /plans and /auth/*.
  await app.register(rateLimit, { global: false });

  app.get("/health", async (_request, reply) => {
    try {
      await deps.checkDb();
      return { status: "ok", db: "up" };
    } catch (error) {
      app.log.error(error, "database health check failed");
      return reply.code(503).send({ status: "degraded", db: "down" });
    }
  });

  if (deps.sites) registerSitesRoutes(app, deps.sites);
  if (deps.geocode) registerGeocodeRoutes(app, deps.geocode);

  if (deps.auth) {
    const guards = await registerAuthRoutes(app, deps.auth, {
      secureCookies: deps.secureCookies ?? false,
    });
    if (deps.vehicles) registerVehiclesRoutes(app, deps.vehicles, guards);
    if (deps.sessions) registerSessionsRoutes(app, deps.sessions, guards);
    if (deps.payments) registerPaymentsRoutes(app, deps.payments, guards);
    if (deps.inspector) registerInspectorRoutes(app, deps.inspector, guards);
    if (deps.admin) registerAdminRoutes(app, deps.admin, guards);
    if (deps.fines && deps.payments) {
      registerFinesRoutes(app, deps.fines, deps.payments, guards);
    }
  }
  if (deps.plans) {
    await registerPlansRoutes(
      app,
      deps.plans,
      undefined,
      deps.plansRateLimitPerMin
        ? { max: deps.plansRateLimitPerMin, timeWindow: "1 minute" }
        : undefined,
    );
  }

  return app;
}
