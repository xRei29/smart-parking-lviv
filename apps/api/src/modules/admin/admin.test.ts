import { HaversineProvider } from "@smart-parking/domain";
import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { DataProtector } from "../../security/crypto.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import { FallbackDistanceProvider } from "../plans/distance/fallback.js";
import { createPlansRepo } from "../plans/repo.js";
import { createPlansService } from "../plans/service.js";
import { createSessionsRepo } from "../sessions/repo.js";
import { createSessionsService } from "../sessions/service.js";
import {
  createAdminRepo,
  type AdminRepo,
  type HolidayRow,
  type Stats,
  type TariffChange,
  type TariffRow,
} from "./repo.js";
import { createAdminService, windowsProblem } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

const daily = { days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" };

describe("windowsProblem", () => {
  it("accepts separate windows and different days", () => {
    expect(windowsProblem([daily])).toBeNull();
    expect(
      windowsProblem([
        { days: [1], from: "08:00", to: "12:00" },
        { days: [1], from: "12:00", to: "20:00" },
        { days: [2], from: "09:00", to: "10:00" },
      ]),
    ).toBeNull();
  });

  it("finds an overlap on a shared weekday", () => {
    const problem = windowsProblem([
      { days: [1, 2], from: "08:00", to: "14:00" },
      { days: [2, 3], from: "13:00", to: "20:00" },
    ]);
    expect(problem).toMatch(/день 2/);
  });
});

/** In-memory admin repository. */
function memoryRepo() {
  const tariffs: TariffRow[] = [
    {
      id: 1,
      code: "T1",
      name: "Тариф 1",
      rateUahPerHour: 45,
      billingStepMin: 15,
      paidWindows: [daily],
      maxStayMin: null,
      zones: [{ code: "I", name: "I зона" }],
      sites: 3,
    },
  ];
  const holidays = new Map<string, string>([["2026-01-01", "Новий рік"]]);
  const repo: AdminRepo = {
    listTariffs: async () => tariffs,
    updateTariff: async (id, change: TariffChange) => {
      const t = tariffs.find((x) => x.id === id);
      if (!t) return null;
      Object.assign(t, change);
      return t;
    },
    listHolidays: async (year) =>
      [...holidays]
        .filter(([date]) => year === undefined || date.startsWith(String(year)))
        .map(([date, name]): HolidayRow => ({ date, name })),
    upsertHoliday: async ({ date, name }) => void holidays.set(date, name),
    deleteHoliday: async (date) => holidays.delete(date),
    stats: async (): Promise<Stats> => ({
      generatedAt: "2026-06-10T10:00:00.000Z",
      users: { drivers: 1, vehicles: 2 },
      sessions: { active: 0, completedLast30Days: 3 },
      payments: { succeeded: 2, failed: 1, revenueUah: 120, revenueLast30DaysUah: 120 },
      fines: { issued: 1, paid: 0, unpaid: 1 },
      planner: { requestsLast24h: 5, avgMs: 900, p95Ms: 1400 },
    }),
  };
  return repo;
}

describe("admin API", () => {
  const users: Record<string, AuthUser> = {
    driver: { id: 1, role: "driver", name: "Водій" },
    inspector: { id: 2, role: "inspector", name: "Інспектор" },
    admin: { id: 3, role: "admin", name: "Адмін" },
  };
  const auth: AuthService = {
    authenticate: async (token) => users[token] ?? null,
    demoLogin: async () => {
      throw new Error("not used");
    },
    verifyTwoFactor: async () => {
      throw new Error("not used");
    },
    register: async () => {
      throw new Error("not used");
    },
    passwordLogin: async () => {
      throw new Error("not used");
    },
    refresh: async () => {
      throw new Error("not used");
    },
    logout: async () => undefined,
  };
  const as = (token: string) => ({ authorization: `Bearer ${token}` });
  const app = async () =>
    buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      admin: createAdminService(memoryRepo()),
    });

  it("is closed to everyone but the administrator", async () => {
    const a = await app();
    const requests = [
      { method: "GET", url: "/admin/tariffs" },
      { method: "PUT", url: "/admin/tariffs/1", payload: {} },
      { method: "GET", url: "/admin/holidays" },
      { method: "POST", url: "/admin/holidays", payload: {} },
      { method: "DELETE", url: "/admin/holidays/2026-01-01" },
      { method: "GET", url: "/admin/stats" },
    ] as const;
    for (const request of requests) {
      expect((await a.inject(request)).statusCode, request.url).toBe(401);
      expect((await a.inject({ ...request, headers: as("driver") })).statusCode).toBe(403);
      expect((await a.inject({ ...request, headers: as("inspector") })).statusCode).toBe(403);
    }
  });

  it("lists and updates a tariff", async () => {
    const a = await app();
    const list = await a.inject({ method: "GET", url: "/admin/tariffs", headers: as("admin") });
    expect(list.json().tariffs[0]).toMatchObject({ code: "T1", rateUahPerHour: 45, sites: 3 });

    const body = {
      rateUahPerHour: 60.456,
      billingStepMin: 30,
      paidWindows: [{ days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00" }],
      maxStayMin: 180,
    };
    const res = await a.inject({
      method: "PUT",
      url: "/admin/tariffs/1",
      headers: as("admin"),
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().tariff).toMatchObject({
      rateUahPerHour: 60.46,
      billingStepMin: 30,
      maxStayMin: 180,
    });
    expect(
      (
        await a.inject({
          method: "PUT",
          url: "/admin/tariffs/99",
          headers: as("admin"),
          payload: body,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("rejects wrong tariff values with readable errors", async () => {
    const a = await app();
    const good = { rateUahPerHour: 40, billingStepMin: 15, paidWindows: [daily], maxStayMin: null };
    const put = (payload: object) =>
      a.inject({ method: "PUT", url: "/admin/tariffs/1", headers: as("admin"), payload });

    expect((await put({ ...good, rateUahPerHour: -1 })).statusCode).toBe(400);
    expect((await put({ ...good, rateUahPerHour: 5000 })).statusCode).toBe(400);
    expect((await put({ ...good, billingStepMin: 0 })).statusCode).toBe(400);
    expect((await put({ ...good, paidWindows: [{ ...daily, from: "9:00" }] })).statusCode).toBe(
      400,
    );
    expect(
      (await put({ ...good, paidWindows: [{ ...daily, from: "20:00", to: "08:00" }] })).statusCode,
    ).toBe(400);
    expect((await put({ ...good, paidWindows: [{ ...daily, days: [1, 1] }] })).statusCode).toBe(
      400,
    );
    expect((await put({ ...good, paidWindows: [{ ...daily, days: [8] }] })).statusCode).toBe(400);
    const overlap = await put({
      ...good,
      paidWindows: [daily, { days: [1], from: "19:00", to: "21:00" }],
    });
    expect(overlap.statusCode).toBe(422);
    expect(overlap.json().code).toBe("overlapping_windows");
    expect((await put({ ...good, maxStayMin: 0 })).statusCode).toBe(400);
  });

  it("adds, lists and removes holidays", async () => {
    const a = await app();
    const add = (payload: object) =>
      a.inject({ method: "POST", url: "/admin/holidays", headers: as("admin"), payload });

    expect((await add({ date: "2026-08-24", name: "День Незалежності" })).statusCode).toBe(201);
    expect((await add({ date: "2026-08-24", name: "Незалежність" })).statusCode).toBe(201); // update
    const list = await a.inject({
      method: "GET",
      url: "/admin/holidays?year=2026",
      headers: as("admin"),
    });
    expect(list.json().holidays).toEqual([
      { date: "2026-01-01", name: "Новий рік" },
      { date: "2026-08-24", name: "Незалежність" },
    ]);

    expect((await add({ date: "2026-02-30", name: "Немає такого дня" })).statusCode).toBe(400);
    expect((await add({ date: "24.08.2026", name: "x" })).statusCode).toBe(400);
    expect((await add({ date: "2026-08-24", name: " " })).statusCode).toBe(400);

    const del = (date: string) =>
      a.inject({ method: "DELETE", url: `/admin/holidays/${date}`, headers: as("admin") });
    expect((await del("2026-08-24")).statusCode).toBe(204);
    expect((await del("2026-08-24")).statusCode).toBe(404);
  });

  it("returns statistics", async () => {
    const a = await app();
    const res = await a.inject({ method: "GET", url: "/admin/stats", headers: as("admin") });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      payments: { revenueUah: 120 },
      fines: { unpaid: 1 },
      planner: { p95Ms: 1400 },
    });
  });
});

/** Thrown at the end of a test transaction so that everything the test changed is rolled back. */
class Rollback extends Error {}

/**
 * Runs `body` inside a transaction that is always rolled back. The tests below change tariffs and
 * holidays; other test files read the same tables at the same time, and a crashed or timed out
 * test must never leave the database changed. Nothing is visible outside the transaction.
 */
async function inRolledBackTransaction(
  db: ReturnType<typeof createDb>,
  body: (trx: ReturnType<typeof createDb>) => Promise<void>,
): Promise<void> {
  try {
    await db.transaction().execute(async (trx) => {
      await body(trx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

describe("a tariff change reaches prices, on the real database", { timeout: 30_000 }, () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const protector = new DataProtector("ab".repeat(32), "s".repeat(32));
  const FULL_WEEK = [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }];
  afterAll(async () => {
    await db.destroy();
  });

  it("changes the session quote and the tariff the planner sees; a holiday makes it free", async () => {
    await inRolledBackTransaction(db, async (trx) => {
      const admin = createAdminRepo(trx);
      // A paid site, its tariff and a point next to it.
      const found = await sql<{ site_id: string; tariff_id: number; lat: number; lng: number }>`
        SELECT s.id::text AS site_id, z.tariff_id, ST_Y(c.geom) AS lat, ST_X(c.geom) AS lng
        FROM parking_sites s
        JOIN tariff_zones z ON z.id = s.tariff_zone_id
        JOIN parking_candidates c ON c.site_id = s.id
        ORDER BY s.id, c.seq LIMIT 1`.execute(trx);
      const site = found.rows[0]!;
      const siteId = Number(site.site_id);

      const sessions = createSessionsService({ repo: createSessionsRepo(trx), protector });
      const plansRepo = createPlansRepo(trx);
      const monday10 = new Date("2026-11-09T10:00:00+02:00");
      const quote = async () =>
        (await sessions.quote({ siteId, durationMin: 60, startAt: monday10 })).quote.feeUah;
      const plannerRate = async () => {
        const near = await plansRepo.candidatesNear([{ lat: site.lat, lng: site.lng }], 50, 50);
        return near.find((c) => c.siteId === siteId)!.tariff!.rateUahPerHour;
      };

      const service = createAdminService(admin);
      const change = { billingStepMin: 15, paidWindows: FULL_WEEK, maxStayMin: null };

      await service.updateTariff(site.tariff_id, { ...change, rateUahPerHour: 40 });
      expect(await quote()).toBe(40);
      expect(await plannerRate()).toBe(40);

      await service.updateTariff(site.tariff_id, { ...change, rateUahPerHour: 90 });
      expect(await quote()).toBe(90); // one hour at the new rate
      expect(await plannerRate()).toBe(90);

      // A holiday is free: the engine reads holidays from the same database.
      await service.addHoliday({ date: "2026-11-09", name: "Тестове свято" });
      expect(await quote()).toBe(0);
      await service.removeHoliday("2026-11-09");
      expect(await quote()).toBe(90);
    });
  });

  it("a plan with only paid parkings gets dearer when the tariff gets dearer", async () => {
    await inRolledBackTransaction(db, async (trx) => {
      const admin = createAdminRepo(trx);
      const found = await sql<{ lat: number; lng: number; tariff_id: number }>`
        SELECT ST_Y(c.geom) AS lat, ST_X(c.geom) AS lng, z.tariff_id
        FROM parking_sites s JOIN tariff_zones z ON z.id = s.tariff_zone_id
        JOIN parking_candidates c ON c.site_id = s.id WHERE z.code = 'I'
        ORDER BY s.id LIMIT 1`.execute(trx);
      const point = found.rows[0]!;
      // Only paid parkings are offered, so the plan has to pay (nothing is written to the database).
      const realRepo = createPlansRepo(trx);
      const plans = createPlansService({
        repo: {
          ...realRepo,
          candidatesNear: async (...args) =>
            (await realRepo.candidatesNear(...args)).filter((c) => c.tariff !== null),
        },
        createDistance: () =>
          new FallbackDistanceProvider(new HaversineProvider(), new HaversineProvider()),
      });
      const balanced = async () =>
        (
          await plans.plan({
            stops: [{ label: "тест", lat: point.lat, lng: point.lng, dwellMin: 60 }],
            arrivalAt: new Date("2026-11-09T10:00:00+02:00"),
            valuePerMin: 20,
            maxWalkMin: 12,
          })
        ).plans.find((p) => p.label === "balanced")!;
      const change = { billingStepMin: 15, paidWindows: FULL_WEEK, maxStayMin: null };

      await admin.updateTariff(point.tariff_id, { ...change, rateUahPerHour: 1 });
      const cheap = await balanced();
      await admin.updateTariff(point.tariff_id, { ...change, rateUahPerHour: 300 });
      const dear = await balanced();

      expect(cheap.feeUah).toBeGreaterThan(0);
      expect(cheap.groups.every((g) => g.parking.zone !== null)).toBe(true);
      // The same request costs more after the tariff of zone I went up.
      expect(dear.totalCostUah).toBeGreaterThan(cheap.totalCostUah);
      expect(dear.feeUah).toBeGreaterThan(cheap.feeUah);
      // The answer never shows an old rate: any zone I parking in it carries the current one.
      for (const g of dear.groups) {
        if (g.parking.zone === "I") expect(g.parking.rateUahPerHour).toBe(300);
      }
    });
  });

  it("builds the statistics with real SQL", async () => {
    const stats = await createAdminRepo(db).stats();
    expect(stats.users.drivers).toBeGreaterThanOrEqual(0);
    expect(stats.fines.unpaid).toBe(stats.fines.issued - stats.fines.paid);
    expect(Number.isFinite(stats.payments.revenueUah)).toBe(true);
    expect(new Date(stats.generatedAt).getTime()).toBeGreaterThan(0);
  });

  it("a rolled back test leaves the tariffs as they were", async () => {
    const before = await createAdminRepo(db).listTariffs();
    await inRolledBackTransaction(db, async (trx) => {
      await createAdminRepo(trx).updateTariff(before[0]!.id, {
        rateUahPerHour: 999,
        billingStepMin: 60,
        paidWindows: FULL_WEEK,
        maxStayMin: 10,
      });
    });
    expect(await createAdminRepo(db).listTariffs()).toEqual(before);
  });
});
