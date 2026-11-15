import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import { createNotificationsRepo, type NotificationRow, type NotificationsRepo } from "./repo.js";
import { createNotificationsService, WARN_BEFORE_END_MIN } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

/** In-memory repository: the rules of the service without a database. */
function memoryRepo() {
  const rows: (NotificationRow & { userId: number })[] = [];
  const repo: NotificationsRepo = {
    createDue: async () => undefined,
    add: async (userId, n) => {
      if (
        n.sessionId !== null &&
        rows.some((r) => r.kind === n.kind && r.sessionId === n.sessionId)
      ) {
        return;
      }
      rows.push({
        id: rows.length + 1,
        userId,
        kind: n.kind,
        sessionId: n.sessionId,
        data: n.data as Record<string, unknown>,
        createdAt: new Date("2026-11-15T10:00:00Z"),
        readAt: null,
      });
    },
    list: async (userId) => rows.filter((r) => r.userId === userId).reverse(),
    markAllRead: async (userId, now) => {
      for (const r of rows) if (r.userId === userId && !r.readAt) r.readAt = now;
    },
  };
  return repo;
}

describe("notifications service", () => {
  it("counts unread ones and marks them all as read", async () => {
    const service = createNotificationsService({ repo: memoryRepo() });
    await service.notify(1, { kind: "autopay_paid", sessionId: 5, data: { amountUah: 60 } });
    await service.notify(1, { kind: "long_stay", sessionId: 6, data: {} });
    await service.notify(2, { kind: "long_stay", sessionId: 7, data: {} });

    const before = await service.overview(1);
    expect(before.unread).toBe(2);
    expect(before.notifications.map((n) => n.kind)).toEqual(["long_stay", "autopay_paid"]);

    await service.markAllRead(1);
    const after = await service.overview(1);
    expect(after.unread).toBe(0);
    expect(after.notifications.every((n) => n.read)).toBe(true);
    expect((await service.overview(2)).unread).toBe(1); // another driver is untouched
  });

  it("does not repeat an event of the same kind for one session", async () => {
    const service = createNotificationsService({ repo: memoryRepo() });
    await service.notify(1, { kind: "autopay_paid", sessionId: 5, data: {} });
    await service.notify(1, { kind: "autopay_paid", sessionId: 5, data: {} });
    expect((await service.overview(1)).notifications).toHaveLength(1);
  });

  it("asks the repository for the due reminders with the agreed thresholds", async () => {
    const seen: unknown[] = [];
    const repo = { ...memoryRepo(), createDue: async (...args: unknown[]) => void seen.push(args) };
    const now = new Date("2026-11-15T10:00:00Z");
    await createNotificationsService({ repo: repo as NotificationsRepo, now: () => now }).overview(
      1,
    );
    expect(seen).toEqual([[1, now, { warnMin: WARN_BEFORE_END_MIN }]]);
  });
});

describe("the bell over HTTP", () => {
  const user: AuthUser = { id: 1, role: "driver", name: "Водій" };
  const auth: AuthService = {
    authenticate: async (token) => (token === "driver" ? user : null),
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

  it("lists the notifications of the signed-in driver and marks them read", async () => {
    const service = createNotificationsService({ repo: memoryRepo() });
    await service.notify(1, { kind: "autopay_paid", sessionId: 5, data: { amountUah: 60 } });
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      notifications: service,
    });
    const headers = { authorization: "Bearer driver" };

    expect((await app.inject({ method: "GET", url: "/notifications" })).statusCode).toBe(401);
    const list = await app.inject({ method: "GET", url: "/notifications", headers });
    expect(list.json()).toMatchObject({ unread: 1, notifications: [{ kind: "autopay_paid" }] });
    const read = await app.inject({ method: "POST", url: "/notifications/read", headers });
    expect(read.json()).toMatchObject({ unread: 0 });
  });
});

class Rollback extends Error {}

describe("the reminders on the real database", { timeout: 30_000 }, () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  afterAll(async () => {
    await db.destroy();
  });

  it("warns before the paid time ends and tells when it has ended, once each, for active sessions", async () => {
    try {
      await db.transaction().execute(async (trx) => {
        const repo = createNotificationsRepo(trx);
        const userId = Number(
          (
            await sql<{ id: string }>`
              INSERT INTO users (login, role, name_enc) VALUES ('test-notif', 'driver', 'x')
              RETURNING id::text AS id`.execute(trx)
          ).rows[0]!.id,
        );
        const vehicleId = Number(
          (
            await sql<{ id: string }>`
              INSERT INTO vehicles (plate_hash, plate_enc) VALUES ('test-notif-hash', 'x')
              RETURNING id::text AS id`.execute(trx)
          ).rows[0]!.id,
        );
        const siteId = Number(
          (
            await sql<{ id: string }>`
              SELECT s.id::text AS id FROM parking_sites s
              JOIN tariff_zones z ON z.id = s.tariff_zone_id LIMIT 1`.execute(trx)
          ).rows[0]!.id,
        );
        const at = (minutes: number) => new Date(Date.UTC(2026, 10, 15, 12, minutes));
        // paid from 12:00 until 13:00
        await sql`
          INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, status,
                                        paid_until, fee_uah)
          VALUES (${userId}, ${vehicleId}, ${siteId}, ${at(0)}, 'ACTIVE', ${at(60)}, 40)`.execute(
          trx,
        );
        const rules = { warnMin: 10 };

        // 12:49: 11 minutes left, too early
        await repo.createDue(userId, at(49), rules);
        expect(await repo.list(userId, 10)).toHaveLength(0);

        // 12:51: 9 minutes left: one reminder, however often the check runs
        await repo.createDue(userId, at(51), rules);
        await repo.createDue(userId, at(52), rules);
        const warned = await repo.list(userId, 10);
        expect(warned.map((r) => r.kind)).toEqual(["expiring"]);
        expect(warned[0]!.data).toMatchObject({ leftMin: 9 });

        // 13:01: the time has run out
        await repo.createDue(userId, at(61), rules);
        expect((await repo.list(userId, 10)).map((r) => r.kind).sort()).toEqual([
          "expired",
          "expiring",
        ]);

        // a stopped session gets no reminders
        await sql`DELETE FROM notifications WHERE user_id = ${userId}`.execute(trx);
        await sql`UPDATE parking_sessions SET status = 'COMPLETED', stopped_at = ${at(30)} WHERE user_id = ${userId}`.execute(
          trx,
        );
        await repo.createDue(userId, at(70), rules);
        expect(await repo.list(userId, 10)).toHaveLength(0);

        // read marks
        await repo.add(userId, { kind: "autopay_paid", sessionId: null, data: { amountUah: 1 } });
        await repo.markAllRead(userId, at(80));
        expect((await repo.list(userId, 10))[0]!.readAt).not.toBeNull();
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  });
});
