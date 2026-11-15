import type { FastifyInstance } from "fastify";
import type { createGuards } from "../auth/guard.js";
import type { NotificationsService } from "./service.js";

/** The bell of the signed-in driver. */
export function registerNotificationsRoutes(
  app: FastifyInstance,
  service: NotificationsService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.get("/notifications", driverOnly, async (request) => service.overview(request.user!.id));

  app.post("/notifications/read", driverOnly, async (request) => {
    await service.markAllRead(request.user!.id);
    return service.overview(request.user!.id);
  });
}
