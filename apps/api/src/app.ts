import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";

export interface AppDeps {
  corsOrigins: string[];
  /** Resolves when the database is reachable, rejects otherwise. */
  checkDb: () => Promise<void>;
  logger?: boolean;
}

/** Builds the Fastify app without starting it, so tests can call it via `app.inject`. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });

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

  return app;
}
