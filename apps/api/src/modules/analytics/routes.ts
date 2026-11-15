import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import { PERIODS, type AnalyticsService } from "./service.js";

const query = z.object({
  days: z.coerce
    .number()
    .refine((n): n is (typeof PERIODS)[number] => (PERIODS as readonly number[]).includes(n))
    .default(30),
});

/** Revenue by day and zone, and where the fines are written (administrator only). */
export function registerAnalyticsRoutes(
  app: FastifyInstance,
  service: AnalyticsService,
  guards: ReturnType<typeof createGuards>,
): void {
  app.get("/admin/analytics", { preHandler: guards.requireAuth("admin") }, async (request) =>
    service.get(query.parse(request.query).days),
  );
}
