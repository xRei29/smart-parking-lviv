import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import type { CardsService } from "./service.js";

const idParams = z.object({ id: z.coerce.number().int().positive() });
const saveBody = z.object({
  cardToken: z.string().min(1).max(100),
  cardBrand: z.enum(["visa", "mastercard", "other"]),
  cardLast4: z.string().regex(/^[0-9]{4}$/),
});

/** Saved cards and the automatic payment of the signed-in driver. */
export function registerCardsRoutes(
  app: FastifyInstance,
  service: CardsService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.get("/cards", driverOnly, async (request) => service.overview(request.user!.id));

  app.post("/cards", driverOnly, async (request, reply) => {
    const body = saveBody.parse(request.body);
    const card = await service.save(request.user!.id, {
      token: body.cardToken,
      brand: body.cardBrand,
      last4: body.cardLast4,
    });
    return reply.code(201).send({ card });
  });

  app.delete("/cards/:id", driverOnly, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await service.remove(request.user!.id, id);
    return reply.code(204).send();
  });

  app.post("/cards/:id/default", driverOnly, async (request) => {
    const { id } = idParams.parse(request.params);
    await service.makeDefault(request.user!.id, id);
    return service.overview(request.user!.id);
  });
}
