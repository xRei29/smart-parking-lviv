import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuditService } from "../audit/audit.js";
import type { createGuards } from "../auth/guard.js";
import type { AdminService } from "./service.js";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "очікується час HH:MM");

const paidWindow = z
  .object({
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, "дні не повинні повторюватись"),
    from: clock,
    to: clock,
  })
  .refine((w) => w.from < w.to, {
    message: "кінець вікна має бути пізніше за початок",
    path: ["to"],
  });

const tariffBody = z.object({
  rateUahPerHour: z.number().min(0).max(1000),
  billingStepMin: z.number().int().min(1).max(120),
  paidWindows: z.array(paidWindow).max(14),
  maxStayMin: z.number().int().min(1).max(1440).nullable(),
});

/** "YYYY-MM-DD" that is a real calendar date (no 2026-02-30). */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "некоректна дата");

const holidayBody = z.object({ date: isoDate, name: z.string().trim().min(1).max(100) });
const idParams = z.object({ id: z.coerce.number().int().positive() });
const dateParams = z.object({ date: isoDate });
const yearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });

/** Everything here is for the `admin` role only (checked on the server for every request). */
export function registerAdminRoutes(
  app: FastifyInstance,
  service: AdminService,
  guards: ReturnType<typeof createGuards>,
  audit?: AuditService,
): void {
  const adminOnly = { preHandler: guards.requireAuth("admin") };

  app.get("/admin/tariffs", adminOnly, async () => ({ tariffs: await service.tariffs() }));

  app.put("/admin/tariffs/:id", adminOnly, async (request) => {
    const { id } = idParams.parse(request.params);
    const change = tariffBody.parse(request.body);
    const tariff = await service.updateTariff(id, change);
    void audit?.record({
      actorId: request.user!.id,
      actorRole: "admin",
      action: "tariff.update",
      target: String(id),
      detail: { rateUahPerHour: change.rateUahPerHour },
    });
    return { tariff };
  });

  app.get("/admin/holidays", adminOnly, async (request) => {
    const { year } = yearQuery.parse(request.query);
    return { holidays: await service.holidays(year) };
  });

  app.post("/admin/holidays", adminOnly, async (request, reply) => {
    const body = holidayBody.parse(request.body);
    const holiday = await service.addHoliday(body);
    void audit?.record({
      actorId: request.user!.id,
      actorRole: "admin",
      action: "holiday.add",
      target: body.date,
      detail: { name: body.name },
    });
    return reply.code(201).send({ holiday });
  });

  app.delete("/admin/holidays/:date", adminOnly, async (request, reply) => {
    const { date } = dateParams.parse(request.params);
    await service.removeHoliday(date);
    void audit?.record({
      actorId: request.user!.id,
      actorRole: "admin",
      action: "holiday.remove",
      target: date,
    });
    return reply.code(204).send();
  });

  app.get("/admin/stats", adminOnly, async () => service.stats());

  // The log of what staff did (newest first).
  app.get("/admin/audit", adminOnly, async (request) => {
    const { limit } = z
      .object({ limit: z.coerce.number().int().min(1).max(200).default(100) })
      .parse(request.query);
    return { entries: audit ? await audit.list(limit) : [] };
  });
}
