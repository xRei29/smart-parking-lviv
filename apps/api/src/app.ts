import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import { registerErrorHandlers } from "./errors.js";
import { registerGeocodeRoutes } from "./modules/geocode/routes.js";
import type { GeocodeService } from "./modules/geocode/service.js";
import { registerPlansRoutes } from "./modules/plans/routes.js";
import type { PlansService } from "./modules/plans/service.js";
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
  logger?: boolean;
}

/** Builds the Fastify app without starting it, so tests can call it via `app.inject`. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });

  registerErrorHandlers(app);
  await app.register(cors, { origin: deps.corsOrigins, credentials: true });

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

  if (deps.plans) await registerPlansRoutes(app, deps.plans);

  return app;
}
