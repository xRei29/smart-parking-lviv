import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import type { InspectorService } from "./service.js";

const plateSchema = z.string().trim().min(1).max(20);

const checkQuery = z.object({
  plate: plateSchema,
  siteId: z.coerce.number().int().positive().optional(),
});

const fineBody = z.object({
  plate: plateSchema,
  siteId: z.number().int().positive(),
  note: z.string().trim().max(300).optional(),
});

/** Inspector tools: check a plate and write a fine. Only the `inspector` role may use them. */
export function registerInspectorRoutes(
  app: FastifyInstance,
  service: InspectorService,
  guards: ReturnType<typeof createGuards>,
): void {
  const inspectorOnly = { preHandler: guards.requireAuth("inspector") };

  app.get("/inspector/check", inspectorOnly, async (request) => {
    const query = checkQuery.parse(request.query);
    return service.check({ plate: query.plate, siteId: query.siteId });
  });

  app.post("/inspector/fines", inspectorOnly, async (request, reply) => {
    const body = fineBody.parse(request.body);
    const fine = await service.issueFine(request.user!.id, body);
    return reply.code(201).send({ fine });
  });
}
