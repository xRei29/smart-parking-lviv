import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import type { VehiclesService } from "./service.js";

const createBody = z.object({ plate: z.string().trim().min(1).max(20) });
const idParams = z.object({ id: z.coerce.number().int().positive() });

/** The garage of the signed-in driver. A driver sees only their own vehicles. */
export function registerVehiclesRoutes(
  app: FastifyInstance,
  service: VehiclesService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.get("/vehicles", driverOnly, async (request) => ({
    vehicles: await service.list(request.user!.id),
  }));

  app.post("/vehicles", driverOnly, async (request, reply) => {
    const { plate } = createBody.parse(request.body);
    const vehicle = await service.add(request.user!.id, plate);
    return reply.code(201).send({ vehicle });
  });

  // PLAN section 9 ("Гараж: додати авто, вибрати активне").
  app.post("/vehicles/:id/activate", driverOnly, async (request) => {
    const { id } = idParams.parse(request.params);
    return { vehicles: await service.activate(request.user!.id, id) };
  });
}
