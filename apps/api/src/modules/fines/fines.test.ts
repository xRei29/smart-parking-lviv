import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { DataProtector } from "../../security/crypto.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import { FakePaymentGateway } from "../payments/gateway.js";
import { createPaymentsRepo, type FineTarget, type PaymentRow } from "../payments/repo.js";
import { createPaymentsService } from "../payments/service.js";
import { createFinesRepo, type MyFineRow } from "./repo.js";
import { createFinesService } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

const protector = new DataProtector("ab".repeat(32), "s".repeat(32));
const ISSUED = new Date("2026-06-01T10:00:00Z");
const DAY = 24 * 3600 * 1000;

describe("my fines", () => {
  const rows: MyFineRow[] = [
    {
      id: 1,
      plateEnc: protector.encrypt("KA1234BM"),
      siteId: 10,
      siteName: "Руська",
      issuedAt: ISSUED,
      dueAt: new Date(ISSUED.getTime() + 30 * DAY),
      amountUah: 400,
      status: "ISSUED",
      note: null,
    },
  ];
  const service = (now: Date) =>
    createFinesService({
      repo: { listForUser: async () => rows },
      protector,
      now: () => now,
    });

  it("shows the discounted amount in the first 10 days", async () => {
    const [fine] = await service(new Date(ISSUED.getTime() + 3 * DAY)).list(1);
    expect(fine).toMatchObject({
      plate: "KA1234BM",
      amountUah: 400,
      amountDueUah: 200,
      discounted: true,
      status: "ISSUED",
    });
    expect(fine!.discountUntil).toBe("2026-06-11T10:00:00.000Z");
  });

  it("shows the growing-fine ladder of the most-fined car in the last 12 months", async () => {
    const make = (id: number, plate: string, issuedAt: Date): MyFineRow => ({
      ...rows[0]!,
      id,
      plateEnc: protector.encrypt(plate),
      issuedAt,
    });
    const now = new Date("2026-11-14T10:00:00Z");
    const many = [
      make(1, "KA1234BM", new Date("2026-03-01T10:00:00Z")),
      make(2, "KA1234BM", new Date("2026-08-01T10:00:00Z")),
      make(3, "AA0001BB", new Date("2026-09-01T10:00:00Z")),
      make(4, "KA1234BM", new Date("2025-01-01T10:00:00Z")), // too old: not counted
    ];
    const svc = createFinesService({
      repo: { listForUser: async () => many },
      protector,
      now: () => now,
    });
    const escalation = svc.escalation(await svc.list(1));
    expect(escalation).toMatchObject({
      steps: [400, 400, 600, 800, 1000],
      priorCount: 2,
      nextAmountUah: 600, // the third fine of KA1234BM
      resetsAt: "2027-03-01T10:00:00.000Z", // when the oldest counted fine drops out
    });
    expect(svc.escalation([])).toMatchObject({ priorCount: 0, nextAmountUah: 400, resetsAt: null });
  });

  it("shows the full amount afterwards", async () => {
    const [fine] = await service(new Date(ISSUED.getTime() + 11 * DAY)).list(1);
    expect(fine).toMatchObject({ amountDueUah: 400, discounted: false });
  });
});

describe("paying a fine through the API", () => {
  const users: Record<string, AuthUser> = {
    driver1: { id: 1, role: "driver", name: "Один" },
    driver2: { id: 2, role: "driver", name: "Два" },
    inspector: { id: 3, role: "inspector", name: "Інспектор" },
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

  async function setup(now: Date) {
    const payments: PaymentRow[] = [];
    const fines: Record<number, FineTarget & { userId: number }> = {
      5: { id: 5, userId: 1, status: "ISSUED", amountUah: 400, issuedAt: ISSUED },
    };
    const paymentsService = createPaymentsService({
      gateway: new FakePaymentGateway(),
      now: () => now,
      repo: {
        findSession: async () => null,
        findByKey: async (userId, key) =>
          payments.find((p) => p.userId === userId && p.idempotencyKey === key) ?? null,
        findFine: async (userId, id) => (fines[id]?.userId === userId ? fines[id]! : null),
        insertPending: async (input) => {
          const same = payments.find(
            (p) => p.userId === input.userId && p.idempotencyKey === input.idempotencyKey,
          );
          if (same) return { status: "key_exists", payment: same };
          if (payments.some((p) => p.targetId === input.targetId && p.status !== "FAILED")) {
            return { status: "target_busy" };
          }
          const payment: PaymentRow = {
            id: payments.length + 1,
            ...input,
            cardBrand: input.cardBrand ?? null,
            cardLast4: input.cardLast4 ?? null,
            status: "PENDING",
            providerRef: null,
            failureReason: null,
            createdAt: now,
          };
          payments.push(payment);
          return { status: "created", payment };
        },
        finish: async (id, result) => {
          const p = payments.find((x) => x.id === id)!;
          Object.assign(p, {
            status: result.status,
            providerRef: result.providerRef ?? null,
            failureReason: result.failureReason ?? null,
          });
          if (result.status === "SUCCEEDED") fines[p.targetId]!.status = "PAID";
          return p;
        },
        list: async () => payments,
      },
    });
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      payments: paymentsService,
      fines: createFinesService({
        repo: { listForUser: async () => [] },
        protector,
        now: () => now,
      }),
    });
    return app;
  }
  const headers = (token: string, key?: string) => ({
    authorization: `Bearer ${token}`,
    ...(key ? { "x-idempotency-key": key } : {}),
  });

  it("charges the discounted amount, repeats safely and refuses a second payment", async () => {
    const app = await setup(new Date(ISSUED.getTime() + 2 * DAY));
    const pay = (key: string) =>
      app.inject({
        method: "POST",
        url: "/fines/5/pay",
        headers: headers("driver1", key),
        payload: {},
      });

    const first = await pay("fine-key-0001");
    expect(first.statusCode).toBe(201);
    expect(first.json().payment).toMatchObject({
      targetType: "fine",
      targetId: 5,
      amountUah: 200,
      status: "SUCCEEDED",
    });
    const replay = await pay("fine-key-0001");
    expect(replay.statusCode).toBe(200);
    expect(replay.headers["idempotent-replay"]).toBe("true");
    const again = await pay("fine-key-0002");
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("already_paid");
  });

  it("charges the full amount after the discount period", async () => {
    const app = await setup(new Date(ISSUED.getTime() + 12 * DAY));
    const res = await app.inject({
      method: "POST",
      url: "/fines/5/pay",
      headers: headers("driver1", "fine-key-0001"),
      payload: {},
    });
    expect(res.json().payment.amountUah).toBe(400);
  });

  it("hides other drivers' fines and checks roles and the key", async () => {
    const app = await setup(new Date(ISSUED.getTime() + DAY));
    const post = (token: string, key?: string) =>
      app.inject({
        method: "POST",
        url: "/fines/5/pay",
        headers: headers(token, key),
        payload: {},
      });
    expect((await post("driver2", "fine-key-0001")).statusCode).toBe(404);
    expect((await post("inspector", "fine-key-0001")).statusCode).toBe(403);
    expect((await post("driver1")).statusCode).toBe(400);
    expect(
      (await app.inject({ method: "POST", url: "/fines/5/pay", payload: {} })).statusCode,
    ).toBe(401);
  });

  it("a declined card leaves the fine unpaid and can be retried", async () => {
    const app = await setup(new Date(ISSUED.getTime() + DAY));
    const declined = await app.inject({
      method: "POST",
      url: "/fines/5/pay",
      headers: headers("driver1", "fine-key-0001"),
      payload: { cardToken: "tok_declined" },
    });
    expect(declined.statusCode).toBe(402);
    const retry = await app.inject({
      method: "POST",
      url: "/fines/5/pay",
      headers: headers("driver1", "fine-key-0002"),
      payload: {},
    });
    expect(retry.statusCode).toBe(201);
  });
});

describe("fines on the real database", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const hash = "test-fine-hash";
  let driverId = 0;
  let otherId = 0;
  let inspectorId = 0;
  let fineId = 0;

  async function clean() {
    await sql`DELETE FROM payments WHERE user_id IN (SELECT id FROM users WHERE login LIKE 'test-fine-%')`.execute(
      db,
    );
    await sql`DELETE FROM fines WHERE vehicle_id IN (SELECT id FROM vehicles WHERE plate_hash = ${hash})`.execute(
      db,
    );
    await sql`DELETE FROM vehicles WHERE plate_hash = ${hash}`.execute(db);
    await sql`DELETE FROM users WHERE login LIKE 'test-fine-%'`.execute(db);
  }
  const makeUser = async (login: string, role: string) => {
    const r = await sql<{ id: string }>`
      INSERT INTO users (login, role, name_enc) VALUES (${login}, ${role}, 'x') RETURNING id::text AS id`.execute(
      db,
    );
    return Number(r.rows[0]!.id);
  };

  beforeAll(async () => {
    await clean();
    driverId = await makeUser("test-fine-driver", "driver");
    otherId = await makeUser("test-fine-other", "driver");
    inspectorId = await makeUser("test-fine-inspector", "inspector");
    const v = await sql<{ id: string }>`
      INSERT INTO vehicles (plate_hash, plate_enc) VALUES (${hash}, ${protector.encrypt("KA7777BM")})
      RETURNING id::text AS id`.execute(db);
    await sql`INSERT INTO user_vehicles (user_id, vehicle_id, role, is_active)
              VALUES (${driverId}, ${v.rows[0]!.id}, 'OWNER', true)`.execute(db);
    const s = await sql<{ id: string }>`
      SELECT id::text AS id FROM parking_sites WHERE tariff_zone_id IS NOT NULL ORDER BY id LIMIT 1`.execute(
      db,
    );
    const f = await sql<{ id: string }>`
      INSERT INTO fines (vehicle_id, inspector_id, site_id, issued_at, due_at, amount_uah, status)
      VALUES (${v.rows[0]!.id}, ${inspectorId}, ${s.rows[0]!.id},
              '2026-06-01T10:00:00Z', '2026-07-01T10:00:00Z', 400, 'ISSUED')
      RETURNING id::text AS id`.execute(db);
    fineId = Number(f.rows[0]!.id);
  });
  afterAll(async () => {
    await clean();
    await db.destroy();
  });

  it("the owner sees the fine, others do not; paying marks it PAID in the same step", async () => {
    const finesRepo = createFinesRepo(db);
    expect((await finesRepo.listForUser(driverId)).map((f) => f.id)).toEqual([fineId]);
    expect(await finesRepo.listForUser(otherId)).toEqual([]);

    const now = new Date("2026-06-04T10:00:00Z");
    const service = createPaymentsService({
      repo: createPaymentsRepo(db),
      gateway: new FakePaymentGateway(),
      now: () => now,
    });
    await expect(
      service.pay(otherId, { targetType: "fine", targetId: fineId }, "real-fine-key-1"),
    ).rejects.toMatchObject({ statusCode: 404 });

    const paid = await service.pay(
      driverId,
      { targetType: "fine", targetId: fineId },
      "real-fine-key-2",
    );
    expect(paid.payment).toMatchObject({ status: "SUCCEEDED", amountUah: 200 });
    expect((await finesRepo.listForUser(driverId))[0]!.status).toBe("PAID");
    await expect(
      service.pay(driverId, { targetType: "fine", targetId: fineId }, "real-fine-key-3"),
    ).rejects.toMatchObject({ code: "already_paid" });
  });
});
