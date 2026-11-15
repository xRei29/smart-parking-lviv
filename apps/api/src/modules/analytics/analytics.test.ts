import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import { createAnalyticsRepo, type AnalyticsRepo } from "./repo.js";
import { createAnalyticsService, kyivDay, lastDays } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

describe("days of the period", () => {
  it("uses the Kyiv date, which can differ from the UTC one", () => {
    expect(kyivDay(new Date("2026-11-14T22:30:00Z"))).toBe("2026-11-15");
    expect(kyivDay(new Date("2026-11-14T21:30:00Z"))).toBe("2026-11-14");
  });

  it("lists the last N days, oldest first, ending today", () => {
    const days = lastDays(new Date("2026-11-15T10:00:00Z"), 3);
    expect(days).toEqual(["2026-11-13", "2026-11-14", "2026-11-15"]);
  });
});

describe("analytics service", () => {
  const repo: AnalyticsRepo = {
    revenueByDay: async () => [
      { date: "2026-11-14", sessionsUah: 120, finesUah: 0 },
      { date: "2026-11-15", sessionsUah: 60.5, finesUah: 200 },
    ],
    revenueByZone: async () => [
      { zone: "I", zoneName: "I зона", color: "#fff", sessionsUah: 180.5, finesUah: 200 },
    ],
    hotspots: async () => [
      { siteId: 1, name: "Руська", lat: 49.84, lng: 24.03, fines: 3 },
      { siteId: 2, name: "Ринок", lat: 49.841, lng: 24.031, fines: 1 },
    ],
  };
  const now = () => new Date("2026-11-15T10:00:00Z");

  it("fills the days with no payments with zeros and adds up the totals", async () => {
    const result = await createAnalyticsService({ repo, now }).get(7);
    expect(result.revenueByDay).toHaveLength(7);
    expect(result.revenueByDay[0]).toEqual({ date: "2026-11-09", sessionsUah: 0, finesUah: 0 });
    expect(result.revenueByDay[6]).toEqual({
      date: "2026-11-15",
      sessionsUah: 60.5,
      finesUah: 200,
    });
    expect(result.totals).toEqual({ sessionsUah: 180.5, finesUah: 200, fines: 4 });
    expect(result.hotspots[0]!.name).toBe("Руська");
  });
});

describe("analytics over HTTP", () => {
  const users: Record<string, AuthUser> = {
    driver: { id: 1, role: "driver", name: "Водій" },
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
  const repo: AnalyticsRepo = {
    revenueByDay: async () => [],
    revenueByZone: async () => [],
    hotspots: async () => [],
  };
  const as = (token: string) => ({ authorization: `Bearer ${token}` });
  const app = () =>
    buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      analytics: createAnalyticsService({ repo }),
    });

  it("is for the administrator only", async () => {
    const a = await app();
    expect((await a.inject({ method: "GET", url: "/admin/analytics" })).statusCode).toBe(401);
    expect(
      (await a.inject({ method: "GET", url: "/admin/analytics", headers: as("driver") }))
        .statusCode,
    ).toBe(403);
    const ok = await a.inject({ method: "GET", url: "/admin/analytics", headers: as("admin") });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().days).toBe(30);
  });

  it("accepts only the known periods", async () => {
    const a = await app();
    const get = (days: string) =>
      a.inject({ method: "GET", url: `/admin/analytics?days=${days}`, headers: as("admin") });
    expect((await get("7")).statusCode).toBe(200);
    expect((await get("90")).json().days).toBe(90);
    expect((await get("5")).statusCode).toBe(400);
    expect((await get("abc")).statusCode).toBe(400);
  });
});

class Rollback extends Error {}

describe("the queries on the real database", { timeout: 30_000 }, () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  afterAll(async () => {
    await db.destroy();
  });

  it("add up payments by day and zone, and rank the sites by fines", async () => {
    try {
      await db.transaction().execute(async (trx) => {
        const repo = createAnalyticsRepo(trx);
        const id = async (query: ReturnType<typeof sql<{ id: string }>>) =>
          Number((await query.execute(trx)).rows[0]!.id);
        const userId = await id(
          sql<{
            id: string;
          }>`INSERT INTO users (login, role, name_enc) VALUES ('test-an', 'driver', 'x') RETURNING id::text AS id`,
        );
        const inspectorId = await id(
          sql<{
            id: string;
          }>`INSERT INTO users (login, role, name_enc) VALUES ('test-an-i', 'inspector', 'x') RETURNING id::text AS id`,
        );
        const vehicleId = await id(
          sql<{
            id: string;
          }>`INSERT INTO vehicles (plate_hash, plate_enc) VALUES ('test-an-hash', 'x') RETURNING id::text AS id`,
        );
        const site = (
          await sql<{ id: string; zone: string }>`
            SELECT s.id::text AS id, z.code AS zone
            FROM parking_sites s JOIN tariff_zones z ON z.id = s.tariff_zone_id LIMIT 1`.execute(
            trx,
          )
        ).rows[0]!;
        const siteId = Number(site.id);
        const now = new Date();
        const hourAgo = new Date(now.getTime() - 3_600_000);
        const sessionId = await id(
          sql<{ id: string }>`
            INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, stopped_at, status, fee_uah)
            VALUES (${userId}, ${vehicleId}, ${siteId}, ${hourAgo}, ${now}, 'COMPLETED', 60)
            RETURNING id::text AS id`,
        );
        const fineId = await id(
          sql<{ id: string }>`
            INSERT INTO fines (vehicle_id, inspector_id, site_id, issued_at, due_at, amount_uah, status)
            VALUES (${vehicleId}, ${inspectorId}, ${siteId}, ${now}, ${new Date(now.getTime() + 30 * 24 * 3_600_000)}, 400, 'ISSUED')
            RETURNING id::text AS id`,
        );
        const pay = (
          type: string,
          target: number,
          amount: number,
          key: string,
          status = "SUCCEEDED",
        ) =>
          sql`
            INSERT INTO payments (user_id, target_type, target_id, amount_uah, status,
                                  idempotency_key, request_hash)
            VALUES (${userId}, ${type}, ${target}, ${amount}, ${status}, ${key}, 'h')`.execute(trx);
        await pay("session", sessionId, 60, "test-an-key-1");
        await pay("fine", fineId, 200, "test-an-key-2");
        // parking is bought through an order now: its payment is parking revenue too
        const orderId = await id(
          sql<{ id: string }>`
            INSERT INTO parking_orders (user_id, vehicle_id, site_id, duration_min, amount_uah, status, expires_at)
            VALUES (${userId}, ${vehicleId}, ${siteId}, 60, 30, 'PAID', ${new Date(now.getTime() + 900_000)})
            RETURNING id::text AS id`,
        );
        await pay("order", orderId, 30, "test-an-key-3");

        const since = new Date(now.getTime() - 24 * 3_600_000);
        const before = await repo.revenueByDay(new Date(now.getTime() + 1000));
        expect(before).toEqual([]); // nothing is paid in the future

        const byDay = await repo.revenueByDay(since);
        const total = byDay.reduce((sum, d) => sum + d.sessionsUah, 0);
        expect(total).toBeGreaterThanOrEqual(90); // a session payment (60) and an order payment (30)
        expect(byDay.reduce((sum, d) => sum + d.finesUah, 0)).toBeGreaterThanOrEqual(200);

        const zone = (await repo.revenueByZone(since)).find((z) => z.zone === site.zone)!;
        expect(zone.sessionsUah).toBeGreaterThanOrEqual(90);
        expect(zone.finesUah).toBeGreaterThanOrEqual(200);

        const spots = await repo.hotspots(since, 5);
        expect(spots.find((s) => s.siteId === siteId)).toMatchObject({ fines: 1 });
        expect(spots[0]!.lat).toBeGreaterThan(49);
        expect(spots[0]!.lng).toBeGreaterThan(23);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  });
});
