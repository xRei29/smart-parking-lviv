import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import type { OrdersService } from "./service.js";

const idParams = z.object({ id: z.coerce.number().int().positive() });
const createBody = z.object({
  siteId: z.number().int().positive(),
  vehicleId: z.number().int().positive().optional(),
  durationMin: z.number().int(),
});
const extendBody = z.object({ durationMin: z.number().int() });

/** Buying parking time: the order is priced here, paid through `/payments`. */
export function registerOrdersRoutes(
  app: FastifyInstance,
  service: OrdersService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.post("/orders", driverOnly, async (request, reply) => {
    const body = createBody.parse(request.body);
    return reply.code(201).send({ order: await service.create(request.user!.id, body) });
  });

  app.post("/sessions/:id/extend", driverOnly, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const { durationMin } = extendBody.parse(request.body);
    return reply.code(201).send({ order: await service.extend(request.user!.id, id, durationMin) });
  });

  app.get("/orders/:id", driverOnly, async (request) => {
    const { id } = idParams.parse(request.params);
    return { order: await service.get(request.user!.id, id) };
  });
}
