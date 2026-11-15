import { computeFee } from "@smart-parking/domain";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { DataProtector } from "../../security/crypto.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import { FakePaymentGateway } from "../payments/gateway.js";
import { createPaymentsRepo, type PaymentRow, type PaymentsRepo } from "../payments/repo.js";
import { createPaymentsService } from "../payments/service.js";
import type { SessionRow, SessionsRepo, SiteTariff, SiteWithTariff } from "../sessions/repo.js";
import { createSessionsRepo } from "../sessions/repo.js";
import { createSessionsService } from "../sessions/service.js";
import { createOrdersRepo, type OrderRow, type OrdersRepo } from "./repo.js";
import { createOrdersService, ORDER_TTL_MS } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

const protector = new DataProtector("ab".repeat(32), "s".repeat(32));

const tariff: SiteTariff = {
  rateUahPerHour: 40,
  billingStepMin: 30,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
};
const site = (id: number, t: SiteTariff | null): SiteWithTariff => ({
  siteId: id,
  name: `Майданчик ${id}`,
  address: null,
  zone: t ? "II" : null,
  zoneName: t ? "II зона" : null,
  tariff: t,
});
const SITES = [site(10, tariff), site(11, null), site(12, { ...tariff, maxStayMin: 180 })];

/** Kyiv summer time is UTC+3. */
const kyiv = (iso: string) => new Date(`${iso}+03:00`);

/** In-memory repositories: enough to test the rules of the service. */
function memory() {
  const sessions: SessionRow[] = [];
  const orders: OrderRow[] = [];
  const sessionsRepo: SessionsRepo = {
    holidays: async () => [],
    findSite: async (id) => SITES.find((s) => s.siteId === id) ?? null,
    resolveVehicle: async (userId, vehicleId) => {
      const own = userId === 1 ? 100 : undefined;
      if (own === undefined) return null;
      return vehicleId === undefined || vehicleId === own ? own : null;
    },
    listActive: async (userId) =>
      sessions.filter((s) => s.userId === userId && s.status === "ACTIVE"),
    listCompleted: async () => [],
    get: async (id) => sessions.find((s) => s.id === id) ?? null,
    complete: async () => null,
    closeExpired: async () => undefined,
  };
  const ordersRepo: OrdersRepo = {
    create: async (input) => {
      const row: OrderRow = {
        id: orders.length + 1,
        siteName: `Майданчик ${input.siteId}`,
        status: "PENDING",
        createdAt: new Date(),
        paidAt: null,
        appliedAt: null,
        ...input,
      };
      orders.push(row);
      return row;
    },
    get: async (id) => orders.find((o) => o.id === id) ?? null,
    applyPaid: async () => null,
    unappliedPaid: async () => [],
  };
  const addSession = (input: { startedAt: Date; paidUntil: Date; siteId?: number }) => {
    const s = SITES.find((x) => x.siteId === (input.siteId ?? 10))!;
    const row: SessionRow = {
      ...s,
      id: sessions.length + 1,
      userId: 1,
      vehicleId: 100,
      plateEnc: protector.encrypt("KA1234BM"),
      startedAt: input.startedAt,
      stoppedAt: null,
      status: "ACTIVE",
      feeUah: 40,
      paidUntil: input.paidUntil,
    };
    sessions.push(row);
    return row;
  };
  return { sessionsRepo, ordersRepo, addSession, orders, sessions };
}

function setup(start: string) {
  const clock = { now: kyiv(start) };
  const m = memory();
  const sessions = createSessionsService({
    repo: m.sessionsRepo,
    protector,
    now: () => clock.now,
  });
  const service = createOrdersService({
    repo: m.ordersRepo,
    sessionsRepo: m.sessionsRepo,
    quote: (input) => sessions.quote(input),
    now: () => clock.now,
  });
  return { service, clock, ...m };
}

describe("making an order for a new session", () => {
  it("is priced by the server from the tariff; the client only names the duration", async () => {
    const { service, clock } = setup("2026-06-10T10:00:00");
    const order = await service.create(1, { siteId: 10, durationMin: 120 });
    expect(order).toMatchObject({
      status: "PENDING",
      amountUah: 80, // 2 hours at 40 UAH
      durationMin: 120,
      site: { id: 10 },
      sessionId: null,
    });
    expect(order.quote).toMatchObject({ paidMinutes: 120, feeUah: 80 });
    expect(Date.parse(order.expiresAt) - clock.now.getTime()).toBe(ORDER_TTL_MS);
  });

  it("charges only the paid part when the time reaches the free evening", async () => {
    const { service } = setup("2026-06-10T19:00:00");
    // 19:00-22:00: only the hour before 20:00 is paid
    expect((await service.create(1, { siteId: 10, durationMin: 180 })).amountUah).toBe(40);
  });

  it("refuses a time that is entirely free", async () => {
    const { service } = setup("2026-06-10T21:00:00");
    await expect(service.create(1, { siteId: 10, durationMin: 120 })).rejects.toMatchObject({
      statusCode: 422,
      code: "nothing_to_pay",
    });
  });

  it("accepts 30 minutes to 12 hours in steps of 30 minutes, and nothing else", async () => {
    const { service } = setup("2026-06-10T08:00:00");
    await expect(service.create(1, { siteId: 10, durationMin: 30 })).resolves.toBeTruthy();
    await expect(service.create(1, { siteId: 10, durationMin: 720 })).resolves.toBeTruthy();
    for (const bad of [0, 15, 45, 750, -30, 1.5]) {
      await expect(service.create(1, { siteId: 10, durationMin: bad })).rejects.toMatchObject({
        statusCode: 400,
        code: "invalid_duration",
      });
    }
  });

  it("respects the longest stay of the tariff", async () => {
    const { service } = setup("2026-06-10T08:00:00");
    await expect(service.create(1, { siteId: 12, durationMin: 180 })).resolves.toBeTruthy();
    await expect(service.create(1, { siteId: 12, durationMin: 210 })).rejects.toMatchObject({
      statusCode: 422,
      code: "max_stay_exceeded",
    });
  });

  it("refuses free and unknown sites, a missing garage and foreign vehicles", async () => {
    const { service } = setup("2026-06-10T10:00:00");
    await expect(service.create(1, { siteId: 11, durationMin: 60 })).rejects.toMatchObject({
      code: "site_is_free",
    });
    await expect(service.create(1, { siteId: 999, durationMin: 60 })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(service.create(5, { siteId: 10, durationMin: 60 })).rejects.toMatchObject({
      code: "no_vehicle",
    });
    await expect(
      service.create(1, { siteId: 10, vehicleId: 777, durationMin: 60 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("asks to extend instead when the car already has paid time", async () => {
    const { service, addSession } = setup("2026-06-10T10:00:00");
    addSession({ startedAt: kyiv("2026-06-10T09:30:00"), paidUntil: kyiv("2026-06-10T11:30:00") });
    await expect(service.create(1, { siteId: 10, durationMin: 60 })).rejects.toMatchObject({
      statusCode: 409,
      code: "session_active",
    });
  });

  it("allows a new order when the earlier paid time has run out", async () => {
    const { service, addSession } = setup("2026-06-10T12:00:00");
    addSession({ startedAt: kyiv("2026-06-10T09:30:00"), paidUntil: kyiv("2026-06-10T11:30:00") });
    await expect(service.create(1, { siteId: 10, durationMin: 60 })).resolves.toBeTruthy();
  });
});

describe("making an order to extend a session", () => {
  it("counts the new time from the end of the paid time", async () => {
    const { service, addSession } = setup("2026-06-10T10:00:00");
    const session = addSession({
      startedAt: kyiv("2026-06-10T09:30:00"),
      paidUntil: kyiv("2026-06-10T19:00:00"),
    });
    // 19:00-21:00: only the first hour is paid
    const order = await service.extend(1, session.id, 120);
    expect(order).toMatchObject({ amountUah: 40, sessionId: session.id, durationMin: 120 });
    expect(order.quote!.startedAt).toBe(kyiv("2026-06-10T19:00:00").toISOString());
  });

  it("counts it from now when the paid time has already run out", async () => {
    const { service, addSession } = setup("2026-06-10T12:00:00");
    const session = addSession({
      startedAt: kyiv("2026-06-10T09:30:00"),
      paidUntil: kyiv("2026-06-10T11:00:00"),
    });
    const order = await service.extend(1, session.id, 60);
    expect(order.quote!.startedAt).toBe(kyiv("2026-06-10T12:00:00").toISOString());
    expect(order.amountUah).toBe(40);
  });

  it("keeps the whole stay within the longest stay of the tariff", async () => {
    const { service, addSession } = setup("2026-06-10T10:00:00");
    const session = addSession({
      siteId: 12,
      startedAt: kyiv("2026-06-10T09:00:00"),
      paidUntil: kyiv("2026-06-10T11:00:00"),
    });
    // 09:00-12:00 is 180 minutes: allowed; one more hour would be 240
    await expect(service.extend(1, session.id, 60)).resolves.toBeTruthy();
    await expect(service.extend(1, session.id, 120)).rejects.toMatchObject({
      code: "max_stay_exceeded",
    });
  });

  it("hides other drivers' sessions and refuses a finished one", async () => {
    const { service, sessions, addSession } = setup("2026-06-10T10:00:00");
    const session = addSession({
      startedAt: kyiv("2026-06-10T09:30:00"),
      paidUntil: kyiv("2026-06-10T11:00:00"),
    });
    await expect(service.extend(2, session.id, 60)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.extend(1, 999, 60)).rejects.toMatchObject({ statusCode: 404 });
    sessions[0]!.status = "COMPLETED";
    await expect(service.extend(1, session.id, 60)).rejects.toMatchObject({
      code: "session_completed",
    });
  });
});

describe("what the payment may take from an order", () => {
  it("gives the fixed amount of the driver's own order", async () => {
    const { service } = setup("2026-06-10T10:00:00");
    const order = await service.create(1, { siteId: 10, durationMin: 60 });
    await expect(service.forPayment(1, order.id)).resolves.toEqual({ id: order.id, amountUah: 40 });
  });

  it("refuses a foreign, an unknown, a paid and an expired order", async () => {
    const { service, clock, orders } = setup("2026-06-10T10:00:00");
    const order = await service.create(1, { siteId: 10, durationMin: 60 });
    await expect(service.forPayment(2, order.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.forPayment(1, 999)).rejects.toMatchObject({ statusCode: 404 });

    clock.now = new Date(clock.now.getTime() + ORDER_TTL_MS + 1000);
    await expect(service.forPayment(1, order.id)).rejects.toMatchObject({
      statusCode: 409,
      code: "order_expired",
    });

    orders[0]!.status = "PAID";
    await expect(service.forPayment(1, order.id)).rejects.toMatchObject({ code: "already_paid" });
  });
});

describe("the orders API", () => {
  const users: Record<string, AuthUser> = {
    driver: { id: 1, role: "driver", name: "Водій" },
    inspector: { id: 3, role: "inspector", name: "Інспектор" },
  };
  const auth = {
    authenticate: async (token: string) => users[token] ?? null,
  } as unknown as AuthService;
  const as = (token: string) => ({ authorization: `Bearer ${token}` });

  it("creates an order, extends a session, and is for drivers only", async () => {
    const s = setup("2026-06-10T10:00:00");
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      orders: s.service,
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: as("driver"),
      payload: { siteId: 10, durationMin: 60 },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().order).toMatchObject({ amountUah: 40, status: "PENDING" });

    const bad = await app.inject({
      method: "POST",
      url: "/orders",
      headers: as("driver"),
      payload: { siteId: 10, durationMin: 45 },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("invalid_duration");

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/orders",
          payload: { siteId: 10, durationMin: 60 },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/orders",
          headers: as("inspector"),
          payload: { siteId: 10, durationMin: 60 },
        })
      ).statusCode,
    ).toBe(403);

    // the session is created only by paying; an extension of a missing session is 404
    const missing = await app.inject({
      method: "POST",
      url: "/sessions/999/extend",
      headers: as("driver"),
      payload: { durationMin: 60 },
    });
    expect(missing.statusCode).toBe(404);
  });
});

class Rollback extends Error {}

describe("paying an order, on the real database", { timeout: 60_000 }, () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  afterAll(async () => {
    await db.destroy();
  });

  /** Runs `body` in a transaction that is always rolled back. */
  async function inRollback(body: (trx: ReturnType<typeof createDb>) => Promise<void>) {
    try {
      await db.transaction().execute(async (trx) => {
        await body(trx);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  }

  async function fixtures(trx: ReturnType<typeof createDb>) {
    const one = async (query: ReturnType<typeof sql<{ id: string }>>) =>
      Number((await query.execute(trx)).rows[0]!.id);
    const userId = await one(
      sql<{
        id: string;
      }>`INSERT INTO users (login, role, name_enc) VALUES ('test-ord', 'driver', 'x') RETURNING id::text AS id`,
    );
    const vehicleId = await one(
      sql<{
        id: string;
      }>`INSERT INTO vehicles (plate_hash, plate_enc) VALUES ('test-ord-hash', 'x') RETURNING id::text AS id`,
    );
    await sql`INSERT INTO user_vehicles (user_id, vehicle_id, role, is_active)
              VALUES (${userId}, ${vehicleId}, 'OWNER', true)`.execute(trx);
    const siteId = await one(
      sql<{
        id: string;
      }>`SELECT id::text AS id FROM parking_sites WHERE tariff_zone_id IS NOT NULL ORDER BY id LIMIT 1`,
    );
    const repo = createOrdersRepo(trx);
    const order = (durationMin: number, amountUah: number, sessionId: number | null = null) =>
      repo.create({
        userId,
        vehicleId,
        siteId,
        sessionId,
        durationMin,
        amountUah,
        expiresAt: new Date(Date.now() + 900_000),
      });
    const session = async (id: number) => (await createSessionsRepo(trx).get(id))!;
    return { repo, order, session, userId, vehicleId, siteId };
  }

  it("a paid order makes an active session that lasts as long as was bought", async () => {
    await inRollback(async (trx) => {
      const { repo, order, session, userId } = await fixtures(trx);
      const now = new Date("2026-06-10T10:00:00Z");
      const created = await order(120, 80);
      const sessionId = (await repo.applyPaid(created.id, now))!;
      expect(sessionId).toBeGreaterThan(0);

      const s = await session(sessionId);
      expect(s).toMatchObject({ status: "ACTIVE", feeUah: 80, userId });
      expect(s.startedAt).toEqual(now);
      expect(s.paidUntil).toEqual(new Date("2026-06-10T12:00:00Z"));
      expect(await repo.get(created.id)).toMatchObject({
        status: "PAID",
        sessionId,
        paidAt: now,
        appliedAt: now,
      });
    });
  });

  it("applying twice adds the time only once", async () => {
    await inRollback(async (trx) => {
      const { repo, order, session } = await fixtures(trx);
      const created = await order(60, 40);
      const first = await repo.applyPaid(created.id, new Date("2026-06-10T10:00:00Z"));
      const again = await repo.applyPaid(created.id, new Date("2026-06-10T10:05:00Z"));
      expect(again).toBe(first);
      expect((await session(first!)).paidUntil).toEqual(new Date("2026-06-10T11:00:00Z"));
      expect((await session(first!)).feeUah).toBe(40);
    });
  });

  it("an extension adds time to the end of the paid time and adds up the money", async () => {
    await inRollback(async (trx) => {
      const { repo, order, session } = await fixtures(trx);
      const first = await repo.applyPaid(
        (await order(60, 40)).id,
        new Date("2026-06-10T10:00:00Z"),
      );
      const more = await order(120, 80, first);
      expect(await repo.applyPaid(more.id, new Date("2026-06-10T10:30:00Z"))).toBe(first);
      const s = await session(first!);
      expect(s.paidUntil).toEqual(new Date("2026-06-10T13:00:00Z")); // 11:00 + 2 h
      expect(s.feeUah).toBe(120);
      expect(s.status).toBe("ACTIVE");
    });
  });

  it("an extension after the paid time ran out counts from the payment", async () => {
    await inRollback(async (trx) => {
      const { repo, order, session } = await fixtures(trx);
      const first = await repo.applyPaid(
        (await order(60, 40)).id,
        new Date("2026-06-10T10:00:00Z"),
      );
      const more = await order(60, 40, first);
      await repo.applyPaid(more.id, new Date("2026-06-10T12:00:00Z")); // an hour late
      expect((await session(first!)).paidUntil).toEqual(new Date("2026-06-10T13:00:00Z"));
    });
  });

  it("a new order closes an old session of the car whose time ran out", async () => {
    await inRollback(async (trx) => {
      const { repo, order, session } = await fixtures(trx);
      const old = await repo.applyPaid((await order(60, 40)).id, new Date("2026-06-10T10:00:00Z"));
      const fresh = await repo.applyPaid(
        (await order(60, 40)).id,
        new Date("2026-06-10T13:00:00Z"),
      );
      expect(fresh).not.toBe(old);
      expect(await session(old!)).toMatchObject({
        status: "COMPLETED",
        stoppedAt: new Date("2026-06-10T11:00:00Z"), // when its paid time ended
      });
      expect((await session(fresh!)).status).toBe("ACTIVE");
    });
  });

  it("a second paid order while the time still runs is added to the same session", async () => {
    await inRollback(async (trx) => {
      const { repo, order, session } = await fixtures(trx);
      const first = await repo.applyPaid(
        (await order(60, 40)).id,
        new Date("2026-06-10T10:00:00Z"),
      );
      const other = await repo.applyPaid(
        (await order(60, 40)).id,
        new Date("2026-06-10T10:10:00Z"),
      );
      expect(other).toBe(first);
      expect((await session(first!)).paidUntil).toEqual(new Date("2026-06-10T12:00:00Z"));
    });
  });

  it("an extension removes the reminders about the old end time", async () => {
    await inRollback(async (trx) => {
      const { repo, order, userId } = await fixtures(trx);
      const first = await repo.applyPaid(
        (await order(60, 40)).id,
        new Date("2026-06-10T10:00:00Z"),
      );
      await sql`INSERT INTO notifications (user_id, kind, session_id, data)
                VALUES (${userId}, 'expiring', ${first}, '{}'::jsonb)`.execute(trx);
      const more = await order(60, 40, first);
      await repo.applyPaid(more.id, new Date("2026-06-10T10:55:00Z"));
      const left = await sql`SELECT 1 FROM notifications WHERE session_id = ${first}`.execute(trx);
      expect(left.rows).toHaveLength(0);
    });
  });

  it("finds paid orders whose time was not added (a crash between the two steps)", async () => {
    await inRollback(async (trx) => {
      const { repo, order, userId } = await fixtures(trx);
      const created = await order(60, 40);
      expect(await repo.unappliedPaid(userId)).toEqual([]); // not paid yet
      await sql`INSERT INTO payments (user_id, target_type, target_id, amount_uah, status,
                                      idempotency_key, request_hash)
                VALUES (${userId}, 'order', ${created.id}, 40, 'SUCCEEDED', 'test-ord-key', 'h')`.execute(
        trx,
      );
      expect(await repo.unappliedPaid(userId)).toEqual([created.id]);
      await repo.applyPaid(created.id, new Date());
      expect(await repo.unappliedPaid(userId)).toEqual([]);
    });
  });
});

describe("the payment of an order (service level)", () => {
  /** A payments repository in memory, enough for one successful or failed payment. */
  function paymentsSetup(failing = false) {
    const stored: PaymentRow[] = [];
    const repo: PaymentsRepo = {
      findSession: async () => null,
      findByKey: async (userId, key) =>
        stored.find((p) => p.userId === userId && p.idempotencyKey === key) ?? null,
      findFine: async () => null,
      insertPending: async (input) => {
        const payment: PaymentRow = {
          id: stored.length + 1,
          ...input,
          cardBrand: input.cardBrand ?? null,
          cardLast4: input.cardLast4 ?? null,
          status: "PENDING",
          providerRef: null,
          failureReason: null,
          createdAt: new Date("2026-06-10T10:00:00Z"),
        };
        stored.push(payment);
        return { status: "created", payment };
      },
      finish: async (id, result) => {
        const p = stored.find((x) => x.id === id)!;
        Object.assign(p, {
          status: result.status,
          providerRef: result.providerRef ?? null,
          failureReason: result.failureReason ?? null,
        });
        return p;
      },
      list: async () => stored,
    };
    const applied: number[] = [];
    const s = setup("2026-06-10T10:00:00");
    const payments = createPaymentsService({
      repo,
      gateway: failing
        ? { charge: async () => ({ status: "failed" as const, reason: "card_declined" }) }
        : new FakePaymentGateway(),
      orders: {
        forPayment: (userId, orderId) => s.service.forPayment(userId, orderId),
        applyPaid: async (orderId) => void applied.push(orderId),
      },
    });
    return { payments, applied, ...s };
  }

  it("charges the amount fixed in the order and then adds the paid time once", async () => {
    const { payments, applied, service } = paymentsSetup();
    const order = await service.create(1, { siteId: 10, durationMin: 120 });
    const { payment } = await payments.pay(
      1,
      { targetType: "order", targetId: order.id },
      "key-order-0001",
    );
    expect(payment).toMatchObject({ status: "SUCCEEDED", amountUah: 80, targetType: "order" });
    expect(applied).toEqual([order.id]);
  });

  it("adds no time when the payment fails", async () => {
    const { payments, applied, service } = paymentsSetup(true);
    const order = await service.create(1, { siteId: 10, durationMin: 60 });
    const { payment } = await payments.pay(
      1,
      { targetType: "order", targetId: order.id },
      "key-order-0002",
    );
    expect(payment.status).toBe("FAILED");
    expect(applied).toEqual([]);
  });

  it("does not take money for an expired order", async () => {
    const { payments, service, clock } = paymentsSetup();
    const order = await service.create(1, { siteId: 10, durationMin: 60 });
    clock.now = new Date(clock.now.getTime() + ORDER_TTL_MS + 1000);
    await expect(
      payments.pay(1, { targetType: "order", targetId: order.id }, "key-order-0003"),
    ).rejects.toMatchObject({ code: "order_expired" });
  });
});

describe(
  "the whole thing on the real database: order, payment, session",
  { timeout: 60_000 },
  () => {
    const db = createDb(process.env["DATABASE_URL"] ?? "");
    const hash = "test-ord-e2e-hash";
    let userId = 0;
    let vehicleId = 0;
    let siteId = 0;

    async function clean() {
      await sql`DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE login = 'test-ord-e2e')`.execute(
        db,
      );
      await sql`DELETE FROM payments WHERE user_id IN (SELECT id FROM users WHERE login = 'test-ord-e2e')`.execute(
        db,
      );
      await sql`DELETE FROM parking_orders WHERE user_id IN (SELECT id FROM users WHERE login = 'test-ord-e2e')`.execute(
        db,
      );
      await sql`DELETE FROM parking_sessions WHERE user_id IN (SELECT id FROM users WHERE login = 'test-ord-e2e')`.execute(
        db,
      );
      await sql`DELETE FROM vehicles WHERE plate_hash = ${hash}`.execute(db);
      await sql`DELETE FROM users WHERE login = 'test-ord-e2e'`.execute(db);
    }

    beforeAll(async () => {
      await clean();
      userId = Number(
        (
          await sql<{
            id: string;
          }>`INSERT INTO users (login, role, name_enc) VALUES ('test-ord-e2e', 'driver', 'x') RETURNING id::text AS id`.execute(
            db,
          )
        ).rows[0]!.id,
      );
      vehicleId = Number(
        (
          await sql<{
            id: string;
          }>`INSERT INTO vehicles (plate_hash, plate_enc) VALUES (${hash}, ${protector.encrypt("KA1234BM")}) RETURNING id::text AS id`.execute(
            db,
          )
        ).rows[0]!.id,
      );
      await sql`INSERT INTO user_vehicles (user_id, vehicle_id, role, is_active)
              VALUES (${userId}, ${vehicleId}, 'OWNER', true)`.execute(db);
      siteId = Number(
        (
          await sql<{
            id: string;
          }>`SELECT id::text AS id FROM parking_sites WHERE tariff_zone_id IS NOT NULL ORDER BY id LIMIT 1`.execute(
            db,
          )
        ).rows[0]!.id,
      );
    });
    afterAll(async () => {
      await clean();
      await db.destroy();
    });

    it("prices on the server, charges that amount, and the session appears only after the payment", async () => {
      const sessionsRepo = createSessionsRepo(db);
      const ordersRepo = createOrdersRepo(db);
      const sessions = createSessionsService({
        repo: sessionsRepo,
        protector,
        beforeList: (id) => orders.reconcile(id),
      });
      const orders = createOrdersService({
        repo: ordersRepo,
        sessionsRepo,
        quote: (input) => sessions.quote(input),
      });
      const payments = createPaymentsService({
        repo: createPaymentsRepo(db),
        gateway: new FakePaymentGateway(),
        orders,
      });

      // a Sunday at noon: the tariff of the zone may be free, so use the fee the server computes
      const order = await orders.create(userId, { siteId, durationMin: 60 }).catch((error) => {
        if ((error as { code?: string }).code === "nothing_to_pay") return null;
        throw error;
      });
      if (!order) return; // the zone is free right now: nothing to pay, nothing to test
      expect(await sessions.active(userId)).toEqual([]); // no session before the payment

      const { payment } = await payments.pay(
        userId,
        { targetType: "order", targetId: order.id },
        "test-ord-e2e-key-1",
      );
      expect(payment).toMatchObject({ status: "SUCCEEDED", amountUah: order.amountUah });

      const [active] = await sessions.active(userId);
      expect(active).toMatchObject({ status: "ACTIVE", feeUah: order.amountUah, expired: false });
      const minutes = (Date.parse(active!.paidUntil) - Date.parse(active!.startedAt)) / 60_000;
      expect(minutes).toBe(60);

      // a repeated payment with the same key changes nothing
      const again = await payments.pay(
        userId,
        { targetType: "order", targetId: order.id },
        "test-ord-e2e-key-1",
      );
      expect(again.replay).toBe(true);
      expect(await sessions.active(userId)).toHaveLength(1);

      // and the computed fee is what the domain says for that interval
      const fee = computeFee(
        (await sessionsRepo.findSite(siteId))!.tariff!,
        new Date(active!.startedAt),
        new Date(active!.paidUntil),
        new Set(await sessionsRepo.holidays()),
      );
      expect(fee.feeUah).toBeGreaterThan(0);
    });
  },
);
