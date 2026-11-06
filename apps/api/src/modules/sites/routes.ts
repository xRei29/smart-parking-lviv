import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { SitesService } from "./service.js";

const MAX_LIMIT = 5000;
const DEFAULT_LIMIT = 2000;

/** "minLon,minLat,maxLon,maxLat" in degrees. */
const bboxSchema = z.string().transform((value, ctx) => {
  const parts = value.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    ctx.addIssue({ code: "custom", message: "очікується minLon,minLat,maxLon,maxLat" });
    return z.NEVER;
  }
  const [minLon, minLat, maxLon, maxLat] = parts as [number, number, number, number];
  if (
    minLon < -180 ||
    maxLon > 180 ||
    minLat < -90 ||
    maxLat > 90 ||
    minLon >= maxLon ||
    minLat >= maxLat
  ) {
    ctx.addIssue({ code: "custom", message: "некоректні межі bbox" });
    return z.NEVER;
  }
  return { minLon, minLat, maxLon, maxLat };
});

const listQuery = z.object({
  bbox: bboxSchema.optional(),
  geometry: z.enum(["full", "centroid"]).default("full"),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
});

const idParams = z.object({ id: z.coerce.number().int().positive() });

export function registerSitesRoutes(app: FastifyInstance, service: SitesService): void {
  // Public until authentication arrives (Phase 7): this is public data.
  app.get("/sites", async (request) => {
    const query = listQuery.parse(request.query);
    return service.list({
      bbox: query.bbox ?? null,
      geometry: query.geometry,
      limit: query.limit,
    });
  });

  app.get("/sites/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    return service.get(id);
  });

  app.get("/zones", async () => service.zones());
}
