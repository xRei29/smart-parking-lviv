import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuditService } from "../audit/audit.js";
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
  audit?: AuditService,
): void {
  const inspectorOnly = { preHandler: guards.requireAuth("inspector") };

  app.get("/inspector/check", inspectorOnly, async (request) => {
    const query = checkQuery.parse(request.query);
    return service.check({ plate: query.plate, siteId: query.siteId });
  });

  // The cars at a site whose paid time has run out.
  app.get("/inspector/sites/:id/expired", inspectorOnly, async (request) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    return service.expired(id);
  });

  app.post("/inspector/fines", inspectorOnly, async (request, reply) => {
    const body = fineBody.parse(request.body);
    const fine = await service.issueFine(request.user!.id, body);
    void audit?.record({
      actorId: request.user!.id,
      actorRole: "inspector",
      action: "fine.issue",
      target: String(fine.id),
      detail: { plate: fine.plate, siteId: fine.site.id, amountUah: fine.amountUah },
    });
    return reply.code(201).send({ fine });
  });
}
