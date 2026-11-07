import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../../errors.js";
import type { PlansService } from "./service.js";

// Roughly the area covered by the routing data (Lviv and surroundings).
const SERVICE_AREA = { minLat: 49.7, maxLat: 49.95, minLng: 23.85, maxLng: 24.2 };

/** The longest single walk a driver is assumed to accept, minutes (about 1.2 km). */
export const DEFAULT_MAX_WALK_MIN = 15;

const stopSchema = z.object({
  label: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  dwellMin: z.number().int().min(5).max(720),
});

const bodySchema = z.object({
  stops: z.array(stopSchema).min(1).max(5),
  arrivalAt: z.iso.datetime({ offset: true }).optional(),
  preferences: z
    .object({
      valuePerMin: z.number().min(0.1).max(20).default(1.5),
      maxWalkMin: z.number().min(3).max(30).default(DEFAULT_MAX_WALK_MIN),
    })
    .default({ valuePerMin: 1.5, maxWalkMin: DEFAULT_MAX_WALK_MIN }),
});

/** Anonymous requests are limited per IP until authentication arrives (Phase 7). */
export const PLANS_RATE_LIMIT = { max: 30, timeWindow: "1 minute" };

export async function registerPlansRoutes(
  app: FastifyInstance,
  service: PlansService,
  now: () => Date = () => new Date(),
  rateLimit: { max: number; timeWindow: string } = PLANS_RATE_LIMIT,
): Promise<void> {
  app.post("/plans", { config: { rateLimit } }, async (request) => {
    const body = bodySchema.parse(request.body);
    const outside = body.stops.findIndex(
      (s) =>
        s.lat < SERVICE_AREA.minLat ||
        s.lat > SERVICE_AREA.maxLat ||
        s.lng < SERVICE_AREA.minLng ||
        s.lng > SERVICE_AREA.maxLng,
    );
    if (outside >= 0) {
      throw new ApiError(
        422,
        "outside_service_area",
        `Точка «${body.stops[outside]!.label}» поза зоною обслуговування (Львів)`,
        { stopIdx: outside },
      );
    }
    return service.plan({
      stops: body.stops,
      arrivalAt: body.arrivalAt ? new Date(body.arrivalAt) : now(),
      valuePerMin: body.preferences.valuePerMin,
      maxWalkMin: body.preferences.maxWalkMin,
    });
  });
}
