import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import {
  DECLINED_TOKEN,
  INSUFFICIENT_TOKEN,
  FakePaymentGateway,
  type ChargeRequest,
  type ChargeResult,
  type PaymentGateway,
} from "./gateway.js";
import {
  createPaymentsRepo,
  type FineTarget,
  type PaymentRow,
  type PaymentsRepo,
  type SessionTarget,
} from "./repo.js";
import { createPaymentsService } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

/** Gateway that counts charges: the number that matters in an idempotency test. */
class CountingGateway implements PaymentGateway {
  charges: ChargeRequest[] = [];
  constructor(private readonly inner: PaymentGateway = new FakePaymentGateway()) {}
  async charge(request: ChargeRequest): Promise<ChargeResult> {
    this.charges.push(request);
    return this.inner.charge(request);
  }
}

/** In-memory repository with the same two unique rules as the SQL. */
function memoryRepo(
  sessions: Record<number, SessionTarget & { userId: number }>,
  fines: Record<number, FineTarget & { userId: number }> = {},
) {
  const payments: PaymentRow[] = [];
  const repo: PaymentsRepo = {
    findSession: async (userId, id) => {
      const s = sessions[id];
      return s && s.userId === userId ? s : null;
    },
    findByKey: async (userId, key) =>
      payments.find((p) => p.userId === userId && p.idempotencyKey === key) ?? null,
    findFine: async (userId, id) => {
      const f = fines[id];
      return f && f.userId === userId ? f : null;
    },
    insertPending: async (input) => {
      const same = payments.find(
        (p) => p.userId === input.userId && p.idempotencyKey === input.idempotencyKey,
      );
      if (same) return { status: "key_exists", payment: same };
      const live = payments.some(
        (p) =>
          p.targetType === input.targetType &&
          p.targetId === input.targetId &&
          (p.status === "PENDING" || p.status === "SUCCEEDED"),
      );
      if (live) return { status: "target_busy" };
      const payment: PaymentRow = {
        id: payments.length + 1,
        ...input,
        cardBrand: input.cardBrand ?? null,
        cardLast4: input.cardLast4 ?? null,
        status: "PENDING",
        providerRef: null,
        failureReason: null,
        createdAt: new Date("2026-06-10T12:00:00Z"),
      };
      payments.push(payment);
      return { status: "created", payment };
    },
    finish: async (id, result) => {
      const p = payments.find((x) => x.id === id)!;
      p.status = result.status;
      p.providerRef = result.providerRef ?? null;
      p.failureReason = result.failureReason ?? null;
      return p;
    },
    list: async (userId) => payments.filter((p) => p.userId === userId),
  };
  return { repo, payments };
}

const completed = (
  id: number,
  userId: number,
  fee: number | null,
): [number, SessionTarget & { userId: number }] => [
  id,
  { id, userId, status: "COMPLETED", feeUah: fee },
];

function setup(gateway: PaymentGateway = new CountingGateway()) {
  const { repo, payments } = memoryRepo(
    Object.fromEntries([
      completed(1, 1, 100),
      completed(2, 1, 0),
      completed(3, 2, 50),
      [4, { id: 4, userId: 1, status: "ACTIVE" as const, feeUah: null }],
    ]),
  );
  return { service: createPaymentsService({ repo, gateway }), payments, gateway };
}

const session1 = { targetType: "session" as const, targetId: 1 };

describe("paying with a saved card", () => {
  const saved = { 7: { token: "tok_saved", brand: "visa", last4: "4242" } } as const;
  const withCards = () => {
    const gateway = new CountingGateway();
    const { repo } = memoryRepo(Object.fromEntries([completed(1, 1, 100)]));
    const service = createPaymentsService({
      repo,
      gateway,
      cards: {
        resolve: async (userId, id) => {
          const card = userId === 1 ? saved[id as 7] : undefined;
          if (!card) throw Object.assign(new Error("not found"), { statusCode: 404 });
          return card;
        },
      },
    });
    return { service, gateway };
  };

  it("takes the token, brand and last 4 digits from the card, not from the request", async () => {
    const { service, gateway } = withCards();
    const { payment } = await service.pay(1, { ...session1, savedCardId: 7 }, "key-saved-0001");
    expect(payment).toMatchObject({ status: "SUCCEEDED", cardBrand: "visa", cardLast4: "4242" });
    expect(gateway.charges[0]!.cardToken).toBe("tok_saved");
  });

  it("refuses a card that is not the driver's own", async () => {
    const { service } = withCards();
    await expect(
      service.pay(2, { ...session1, savedCardId: 7 }, "key-saved-0002"),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("does not support saved cards without the cards dependency", async () => {
    const { service } = setup();
    await expect(
      service.pay(1, { ...session1, savedCardId: 7 }, "key-saved-0003"),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("paying for a session", () => {
  it("charges the server-side amount once and stores the result", async () => {
    const { service, gateway } = setup();
    const { payment, replay } = await service.pay(1, session1, "key-0001-aaaa");
    expect(replay).toBe(false);
    expect(payment).toMatchObject({ status: "SUCCEEDED", amountUah: 100, targetId: 1 });
    expect(payment.providerRef).toBe(`fake_${payment.id}`);
    expect((gateway as CountingGateway).charges).toHaveLength(1);
    expect((gateway as CountingGateway).charges[0]!.amountUah).toBe(100);
  });

  it("a repeated request with the same key does not charge again", async () => {
    const { service, gateway } = setup();
    const first = await service.pay(1, session1, "key-0001-aaaa");
    const second = await service.pay(1, session1, "key-0001-aaaa");
    expect(second.replay).toBe(true);
    expect(second.payment).toEqual(first.payment);
    expect((gateway as CountingGateway).charges).toHaveLength(1);
  });

  it("the same key with another body is refused", async () => {
    const { service } = setup();
    await service.pay(1, session1, "key-0001-aaaa");
    await expect(
      service.pay(1, { ...session1, cardToken: "tok_other" }, "key-0001-aaaa"),
    ).rejects.toMatchObject({ statusCode: 422, code: "idempotency_key_reuse" });
  });

  it("another key cannot pay a session that is already paid", async () => {
    const { service, gateway } = setup();
    await service.pay(1, session1, "key-0001-aaaa");
    await expect(service.pay(1, session1, "key-0002-bbbb")).rejects.toMatchObject({
      statusCode: 409,
      code: "already_paid",
    });
    expect((gateway as CountingGateway).charges).toHaveLength(1);
  });

  it("keys of different users do not collide", async () => {
    const { service } = setup();
    await service.pay(1, session1, "shared-key-0001");
    const other = await service.pay(2, { targetType: "session", targetId: 3 }, "shared-key-0001");
    expect(other.replay).toBe(false);
  });

  it("remembers only the brand and the last 4 digits, and numbers the receipt", async () => {
    const { service } = setup();
    const { payment } = await service.pay(
      1,
      { ...session1, cardToken: "tok_ok", cardBrand: "visa", cardLast4: "4242" },
      "key-card-0001",
    );
    expect(payment).toMatchObject({
      status: "SUCCEEDED",
      cardBrand: "visa",
      cardLast4: "4242",
      receiptNo: "SP-2026-000001",
    });
    expect(JSON.stringify(payment)).not.toContain("tok_ok");
  });

  it("explains a card with no money on it", async () => {
    const { service } = setup();
    const { payment } = await service.pay(
      1,
      { ...session1, cardToken: INSUFFICIENT_TOKEN },
      "key-card-0002",
    );
    expect(payment).toMatchObject({ status: "FAILED", failureReason: "insufficient_funds" });
  });

  it("a declined card fails once, is replayed as failed, and a new key can retry", async () => {
    const { service, gateway } = setup();
    const declined = await service.pay(
      1,
      { ...session1, cardToken: DECLINED_TOKEN },
      "key-0001-aaaa",
    );
    expect(declined.payment).toMatchObject({ status: "FAILED", failureReason: "card_declined" });

    const replayed = await service.pay(
      1,
      { ...session1, cardToken: DECLINED_TOKEN },
      "key-0001-aaaa",
    );
    expect(replayed).toMatchObject({ replay: true, payment: { status: "FAILED" } });
    expect((gateway as CountingGateway).charges).toHaveLength(1);

    const retry = await service.pay(1, session1, "key-0002-bbbb");
    expect(retry.payment.status).toBe("SUCCEEDED");
  });

  it("a crashing gateway gives a failed payment, not a 500, and can be retried", async () => {
    let first = true;
    const flaky: PaymentGateway = {
      charge: async () => {
        if (first) {
          first = false;
          throw new Error("timeout");
        }
        return { status: "succeeded", providerRef: "ok" };
      },
    };
    const { service } = setup(flaky);
    const failed = await service.pay(1, session1, "key-0001-aaaa");
    expect(failed.payment).toMatchObject({ status: "FAILED", failureReason: "gateway_error" });
    expect((await service.pay(1, session1, "key-0002-bbbb")).payment.status).toBe("SUCCEEDED");
  });

  it("two parallel requests with one key charge once; the second is told to wait", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = new CountingGateway({
      charge: async () => {
        await gate;
        return { status: "succeeded", providerRef: "slow" };
      },
    });
    const { service } = setup(slow);
    const first = service.pay(1, session1, "key-0001-aaaa");
    await new Promise((r) => setTimeout(r, 10));
    await expect(service.pay(1, session1, "key-0001-aaaa")).rejects.toMatchObject({
      statusCode: 409,
      code: "payment_in_progress",
    });
    release();
    expect((await first).payment.status).toBe("SUCCEEDED");
    expect(slow.charges).toHaveLength(1);
  });

  it("refuses an active session, a free one and someone else's", async () => {
    const { service } = setup();
    await expect(
      service.pay(1, { ...session1, targetId: 4 }, "key-0001-aaaa"),
    ).rejects.toMatchObject({
      code: "session_active",
    });
    await expect(
      service.pay(1, { ...session1, targetId: 2 }, "key-0002-bbbb"),
    ).rejects.toMatchObject({
      statusCode: 422,
      code: "nothing_to_pay",
    });
    await expect(
      service.pay(1, { ...session1, targetId: 3 }, "key-0003-cccc"),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("lists only the user's own payments", async () => {
    const { service } = setup();
    await service.pay(1, session1, "key-0001-aaaa");
    await service.pay(2, { targetType: "session", targetId: 3 }, "key-0001-aaaa");
    expect(await service.list(1)).toHaveLength(1);
    expect((await service.list(2))[0]!.targetId).toBe(3);
  });
});

describe("payments API", () => {
  const users: Record<string, AuthUser> = {
    driver1: { id: 1, role: "driver", name: "Один" },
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
  const headers = (key?: string) => ({
    authorization: "Bearer driver1",
    ...(key ? { "x-idempotency-key": key } : {}),
  });

  async function app() {
    return buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      payments: setup().service,
    });
  }

  it("requires a signed-in driver and a valid idempotency key", async () => {
    const a = await app();
    const payload = { targetType: "session", targetId: 1 };
    expect((await a.inject({ method: "POST", url: "/payments", payload })).statusCode).toBe(401);
    const inspector = await a.inject({
      method: "POST",
      url: "/payments",
      payload,
      headers: { authorization: "Bearer inspector", "x-idempotency-key": "key-0001-aaaa" },
    });
    expect(inspector.statusCode).toBe(403);

    const missing = await a.inject({
      method: "POST",
      url: "/payments",
      payload,
      headers: headers(),
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().code).toBe("idempotency_key_required");
    const short = await a.inject({
      method: "POST",
      url: "/payments",
      payload,
      headers: headers("abc"),
    });
    expect(short.statusCode).toBe(400);
  });

  it("201 on the first payment, 200 with Idempotent-Replay on a repeat, 402 when declined", async () => {
    const a = await app();
    const post = (payload: object, key: string) =>
      a.inject({ method: "POST", url: "/payments", payload, headers: headers(key) });

    const first = await post({ targetType: "session", targetId: 1 }, "key-0001-aaaa");
    expect(first.statusCode).toBe(201);
    expect(first.headers["idempotent-replay"]).toBeUndefined();
    const again = await post({ targetType: "session", targetId: 1 }, "key-0001-aaaa");
    expect(again.statusCode).toBe(200);
    expect(again.headers["idempotent-replay"]).toBe("true");
    expect(again.json()).toEqual(first.json());

    const declined = await post(
      { targetType: "session", targetId: 3, cardToken: DECLINED_TOKEN },
      "key-0009-zzzz",
    );
    // session 3 belongs to user 2: it looks missing for user 1
    expect(declined.statusCode).toBe(404);
  });

  it("returns 402 with the failed payment for a declined card", async () => {
    const { repo } = memoryRepo({ 1: { id: 1, userId: 1, status: "COMPLETED", feeUah: 80 } });
    const service = createPaymentsService({ repo, gateway: new FakePaymentGateway() });
    const a = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      payments: service,
    });
    const res = await a.inject({
      method: "POST",
      url: "/payments",
      payload: { targetType: "session", targetId: 1, cardToken: DECLINED_TOKEN },
      headers: headers("key-0001-aaaa"),
    });
    expect(res.statusCode).toBe(402);
    expect(res.json().payment).toMatchObject({ status: "FAILED", failureReason: "card_declined" });
  });

  it("validates the body", async () => {
    const a = await app();
    const res = await a.inject({
      method: "POST",
      url: "/payments",
      payload: { targetType: "pizza", targetId: 1 },
      headers: headers("key-0001-aaaa"),
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("payments on the real database: no double charge", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const hash = "test-payment-hash";
  let userId = 0;
  let sessionId = 0;

  async function clean() {
    await sql`DELETE FROM payments WHERE user_id IN (SELECT id FROM users WHERE login = 'test-pay')`.execute(
      db,
    );
    await sql`DELETE FROM parking_sessions WHERE user_id IN (SELECT id FROM users WHERE login = 'test-pay')`.execute(
      db,
    );
    await sql`DELETE FROM vehicles WHERE plate_hash = ${hash}`.execute(db);
    await sql`DELETE FROM users WHERE login = 'test-pay'`.execute(db);
  }

  beforeAll(async () => {
    await clean();
    const u = await sql<{ id: string }>`
      INSERT INTO users (login, role, name_enc) VALUES ('test-pay', 'driver', 'x')
      RETURNING id::text AS id`.execute(db);
    userId = Number(u.rows[0]!.id);
    const v = await sql<{ id: string }>`
      INSERT INTO vehicles (plate_hash, plate_enc) VALUES (${hash}, 'x') RETURNING id::text AS id`.execute(
      db,
    );
    const s = await sql<{ id: string }>`
      SELECT id::text AS id FROM parking_sites WHERE tariff_zone_id IS NOT NULL ORDER BY id LIMIT 1`.execute(
      db,
    );
    const ps = await sql<{ id: string }>`
      INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, stopped_at, status, fee_uah)
      VALUES (${userId}, ${v.rows[0]!.id}, ${s.rows[0]!.id},
              '2026-06-10T10:00:00Z', '2026-06-10T11:00:00Z', 'COMPLETED', 50)
      RETURNING id::text AS id`.execute(db);
    sessionId = Number(ps.rows[0]!.id);
  });
  afterAll(async () => {
    await clean();
    await db.destroy();
  });

  it("ten parallel requests with one key charge exactly once", async () => {
    const gateway = new CountingGateway();
    const service = createPaymentsService({ repo: createPaymentsRepo(db), gateway });
    const request = { targetType: "session" as const, targetId: sessionId };

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.pay(userId, request, "real-db-key-0001")),
    );
    expect(gateway.charges).toHaveLength(1);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    for (const r of results) {
      if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "payment_in_progress" });
    }

    // After the dust settles a repeat is a clean replay of the stored success.
    const replay = await service.pay(userId, request, "real-db-key-0001");
    expect(replay).toMatchObject({ replay: true, payment: { status: "SUCCEEDED", amountUah: 50 } });

    const rows = await sql<{ n: string }>`
      SELECT count(*) AS n FROM payments WHERE user_id = ${userId}`.execute(db);
    expect(Number(rows.rows[0]!.n)).toBe(1);
  });

  it("a different key cannot pay the same session again", async () => {
    const gateway = new CountingGateway();
    const service = createPaymentsService({ repo: createPaymentsRepo(db), gateway });
    await expect(
      service.pay(userId, { targetType: "session", targetId: sessionId }, "real-db-key-0002"),
    ).rejects.toMatchObject({ code: "already_paid" });
    expect(gateway.charges).toHaveLength(0);
  });
});
