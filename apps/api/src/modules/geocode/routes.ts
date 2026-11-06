import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { GeocodeService } from "./service.js";

const querySchema = z.object({
  q: z.string().trim().min(3, "потрібно щонайменше 3 символи").max(100),
});

export function registerGeocodeRoutes(app: FastifyInstance, service: GeocodeService): void {
  // GET /geocode?q=вулиця Драгоманова -> { results: [{label, lat, lng, kind}], degraded }
  app.get("/geocode", async (request) => {
    const { q } = querySchema.parse(request.query);
    return service.search(q);
  });
}
