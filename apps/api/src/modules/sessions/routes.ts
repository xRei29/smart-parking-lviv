import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import { MAX_QUOTE_MIN, type SessionsService } from "./service.js";

const startBody = z.object({
  siteId: z.number().int().positive(),
  vehicleId: z.number().int().positive().optional(),
});
const idParams = z.object({ id: z.coerce.number().int().positive() });
const quoteQuery = z.object({
  siteId: z.coerce.number().int().positive(),
  durationMin: z.coerce.number().int().min(1).max(MAX_QUOTE_MIN),
  startAt: z.iso.datetime({ offset: true }).optional(),
});

export function registerSessionsRoutes(
  app: FastifyInstance,
  service: SessionsService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.post("/sessions", driverOnly, async (request, reply) => {
    const body = startBody.parse(request.body);
    const session = await service.start(request.user!.id, body);
    return reply.code(201).send({ session });
  });

  app.post("/sessions/:id/stop", driverOnly, async (request) => {
    const { id } = idParams.parse(request.params);
    return { session: await service.stop(request.user!.id, id) };
  });

  app.get("/sessions/active", driverOnly, async (request) => ({
    sessions: await service.active(request.user!.id),
  }));

  app.get("/sessions/history", driverOnly, async (request) => ({
    sessions: await service.history(request.user!.id),
  }));

  // How much a stay of `durationMin` at a site would cost if it started now (or at `startAt`).
  app.get("/sessions/quote", driverOnly, async (request) => {
    const query = quoteQuery.parse(request.query);
    return service.quote({
      siteId: query.siteId,
      durationMin: query.durationMin,
      startAt: query.startAt ? new Date(query.startAt) : undefined,
    });
  });
}
