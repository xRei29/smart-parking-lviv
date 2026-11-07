import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { DataProtector } from "../../security/crypto.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import {
  createSessionsRepo,
  type SessionRow,
  type SessionsRepo,
  type SiteTariff,
  type SiteWithTariff,
} from "./repo.js";
import { createSessionsService } from "./service.js";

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
const paidSite: SiteWithTariff = {
  siteId: 10,
  name: "Вулиця Руська",
  address: "Руська",
  zone: "II",
  zoneName: "II зона",
  tariff,
};
const freeSite: SiteWithTariff = {
  ...paidSite,
  siteId: 11,
  zone: null,
  zoneName: null,
  tariff: null,
};

/** Kyiv summer time is UTC+3: "17:50 Kyiv" = 14:50Z. */
const kyiv = (iso: string) => new Date(`${iso}+03:00`);

function memoryRepo(options: { holidays?: string[]; vehicles?: Record<number, number> } = {}) {
  const sessions: SessionRow[] = [];
  const vehicles = options.vehicles ?? { 1: 100, 2: 200 }; // userId -> active vehicleId
  const repo: SessionsRepo = {
    holidays: async () => options.holidays ?? [],
    findSite: async (id) => [paidSite, freeSite].find((s) => s.siteId === id) ?? null,
    resolveVehicle: async (userId, vehicleId) => {
      const own = vehicles[userId];
      if (own === undefined) return null;
      if (vehicleId === undefined || vehicleId === own) return own;
      return null;
    },
    create: async ({ userId, vehicleId, siteId, startedAt }) => {
      if (sessions.some((s) => s.vehicleId === vehicleId && s.status === "ACTIVE")) {
        return { status: "busy" };
      }
      const site = [paidSite, freeSite].find((s) => s.siteId === siteId)!;
      const session: SessionRow = {
        ...site,
        id: sessions.length + 1,
        userId,
        vehicleId,
        plateEnc: protector.encrypt("KA1234BM"),
        startedAt,
        stoppedAt: null,
        status: "ACTIVE",
        feeUah: null,
        paid: false,
      };
      sessions.push(session);
      return { status: "created", session };
    },
    listActive: async (userId) =>
      sessions.filter((s) => s.userId === userId && s.status === "ACTIVE"),
    listCompleted: async (userId, limit) =>
      sessions
        .filter((s) => s.userId === userId && s.status === "COMPLETED")
        .sort((a, b) => b.stoppedAt!.getTime() - a.stoppedAt!.getTime())
        .slice(0, limit),
    get: async (id) => sessions.find((s) => s.id === id) ?? null,
    complete: async (id, stoppedAt, feeUah) => {
      const s = sessions.find((x) => x.id === id);
      if (!s || s.status !== "ACTIVE") return null;
      Object.assign(s, { status: "COMPLETED", stoppedAt, feeUah });
      return s;
    },
  };
  return repo;
}

function setup(start: string, options: Parameters<typeof memoryRepo>[0] = {}) {
  const clock = { now: kyiv(start) };
  const service = createSessionsService({
    repo: memoryRepo(options),
    protector,
    now: () => clock.now,
  });
  return { service, clock };
}

describe("starting a session", () => {
  it("starts at a paid site for the active vehicle", async () => {
    const { service } = setup("2026-06-10T17:50:00");
    const session = await service.start(1, { siteId: 10 });
    expect(session).toMatchObject({ status: "ACTIVE", plate: "KA1234BM", feeUah: 0 });
    expect(session.site).toMatchObject({ id: 10, zone: "II", rateUahPerHour: 40 });
    expect(session.stoppedAt).toBeNull();
  });

  it("refuses free sites, unknown sites, a missing garage and foreign vehicles", async () => {
    const { service } = setup("2026-06-10T17:50:00", { vehicles: { 1: 100 } });
    await expect(service.start(1, { siteId: 11 })).rejects.toMatchObject({
      statusCode: 422,
      code: "site_is_free",
    });
    await expect(service.start(1, { siteId: 999 })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.start(5, { siteId: 10 })).rejects.toMatchObject({ code: "no_vehicle" });
    await expect(service.start(1, { siteId: 10, vehicleId: 777 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("does not allow two active sessions for one vehicle", async () => {
    const { service } = setup("2026-06-10T17:50:00");
    await service.start(1, { siteId: 10 });
    await expect(service.start(1, { siteId: 10 })).rejects.toMatchObject({
      statusCode: 409,
      code: "session_active",
    });
  });
});

describe("fee of a session", () => {
  it("shows the fee so far while active", async () => {
    const { service, clock } = setup("2026-06-10T17:50:00");
    await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T18:50:00");
    const [active] = await service.active(1);
    // 60 paid minutes -> 2 steps of 30 -> 40 UAH
    expect(active!.quote).toMatchObject({ paidMinutes: 60, billedMinutes: 60, feeUah: 40 });
    expect(active!.feeUah).toBe(40);
  });

  it("splits the stay into paid and free stretches when it crosses 20:00", async () => {
    const { service, clock } = setup("2026-06-10T17:50:00");
    const { id } = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T20:10:00");
    const done = await service.stop(1, id);
    // 17:50-20:00 = 130 paid minutes -> rounded up to 150 -> 100 UAH; 20:00-20:10 is free
    expect(done).toMatchObject({ status: "COMPLETED", feeUah: 100 });
    expect(done.quote).toMatchObject({ paidMinutes: 130, billedMinutes: 150 });
    expect(done.quote.intervals.map((i) => i.paid)).toEqual([true, false]);
  });

  it("a night session is free", async () => {
    const { service, clock } = setup("2026-06-10T21:00:00");
    const { id } = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-11T07:00:00");
    expect((await service.stop(1, id)).feeUah).toBe(0);
  });

  it("a holiday is free", async () => {
    const { service, clock } = setup("2026-06-10T10:00:00", { holidays: ["2026-06-10"] });
    const { id } = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T14:00:00");
    expect((await service.stop(1, id)).feeUah).toBe(0);
  });
});

describe("stopping a session", () => {
  it("is idempotent: a repeated stop returns the same result", async () => {
    const { service, clock } = setup("2026-06-10T17:50:00");
    const { id } = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T18:50:00");
    const first = await service.stop(1, id);
    clock.now = kyiv("2026-06-10T23:00:00");
    const second = await service.stop(1, id);
    expect(second).toEqual(first);
    expect(second.feeUah).toBe(40);
    expect(await service.active(1)).toEqual([]);
  });

  it("frees the vehicle for the next session", async () => {
    const { service, clock } = setup("2026-06-10T17:50:00");
    const { id } = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T18:00:00");
    await service.stop(1, id);
    await expect(service.start(1, { siteId: 10 })).resolves.toMatchObject({ status: "ACTIVE" });
  });

  it("hides sessions of other users", async () => {
    const { service } = setup("2026-06-10T17:50:00");
    const { id } = await service.start(1, { siteId: 10 });
    await expect(service.stop(2, id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.stop(1, 999)).rejects.toMatchObject({ statusCode: 404 });
    expect(await service.active(2)).toEqual([]);
  });
});

describe("history", () => {
  it("lists completed sessions, newest first, only the user's own", async () => {
    const { service, clock } = setup("2026-06-10T10:00:00", { vehicles: { 1: 100, 2: 200 } });
    const first = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T11:00:00");
    await service.stop(1, first.id);
    const second = await service.start(1, { siteId: 10 });
    clock.now = kyiv("2026-06-10T13:00:00");
    await service.stop(1, second.id);
    const other = await service.start(2, { siteId: 10 });
    await service.stop(2, other.id);

    const history = await service.history(1);
    expect(history.map((s) => s.id)).toEqual([second.id, first.id]);
    expect(history.every((s) => s.status === "COMPLETED")).toBe(true);
    expect(history[0]).toMatchObject({ feeUah: 80, paid: false });
  });
});

describe("quote", () => {
  it("estimates a stay from a given start", async () => {
    const { service } = setup("2026-06-10T10:00:00");
    const { quote, site } = await service.quote({
      siteId: 10,
      durationMin: 120,
      startAt: kyiv("2026-06-10T10:00:00"),
    });
    expect(site.id).toBe(10);
    expect(quote).toMatchObject({ paidMinutes: 120, feeUah: 80 });
  });

  it("counts the free evening: 19:00 for 3 hours is one paid hour", async () => {
    const { service } = setup("2026-06-10T19:00:00");
    const { quote } = await service.quote({ siteId: 10, durationMin: 180 });
    expect(quote).toMatchObject({ paidMinutes: 60, feeUah: 40 });
  });

  it("refuses free sites", async () => {
    const { service } = setup("2026-06-10T10:00:00");
    await expect(service.quote({ siteId: 11, durationMin: 60 })).rejects.toMatchObject({
      code: "site_is_free",
    });
  });
});

describe("sessions API", () => {
  const users: Record<string, AuthUser> = {
    driver1: { id: 1, role: "driver", name: "Один" },
    inspector: { id: 3, role: "inspector", name: "Інспектор" },
  };
  const auth: AuthService = {
    authenticate: async (token) => users[token] ?? null,
    demoLogin: async () => {
      throw new Error("not used");
    },
    refresh: async () => {
      throw new Error("not used");
    },
    logout: async () => undefined,
  };
  const as = (token: string) => ({ authorization: `Bearer ${token}` });

  async function app() {
    const { service, clock } = setup("2026-06-10T17:50:00");
    const instance = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      sessions: service,
    });
    return { app: instance, clock };
  }

  it("runs the whole cycle: start, active, stop", async () => {
    const { app: a, clock } = await app();
    const started = await a.inject({
      method: "POST",
      url: "/sessions",
      headers: as("driver1"),
      payload: { siteId: 10 },
    });
    expect(started.statusCode).toBe(201);
    const id = started.json().session.id;

    clock.now = kyiv("2026-06-10T18:50:00");
    const active = await a.inject({
      method: "GET",
      url: "/sessions/active",
      headers: as("driver1"),
    });
    expect(active.json().sessions).toHaveLength(1);

    const stopped = await a.inject({
      method: "POST",
      url: `/sessions/${id}/stop`,
      headers: as("driver1"),
    });
    expect(stopped.json().session).toMatchObject({ status: "COMPLETED", feeUah: 40 });
  });

  it("protects every endpoint and validates input", async () => {
    const { app: a } = await app();
    for (const [method, url] of [
      ["POST", "/sessions"],
      ["GET", "/sessions/active"],
      ["GET", "/sessions/quote?siteId=10&durationMin=60"],
      ["POST", "/sessions/1/stop"],
    ] as const) {
      expect((await a.inject({ method, url })).statusCode).toBe(401);
      expect((await a.inject({ method, url, headers: as("inspector") })).statusCode).toBe(403);
    }
    const bad = await a.inject({
      method: "POST",
      url: "/sessions",
      headers: as("driver1"),
      payload: { siteId: "x" },
    });
    expect(bad.statusCode).toBe(400);
    const tooLong = await a.inject({
      method: "GET",
      url: "/sessions/quote?siteId=10&durationMin=100000",
      headers: as("driver1"),
    });
    expect(tooLong.statusCode).toBe(400);
  });

  it("answers a quote request", async () => {
    const { app: a } = await app();
    const res = await a.inject({
      method: "GET",
      url: "/sessions/quote?siteId=10&durationMin=60",
      headers: as("driver1"),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().quote).toMatchObject({ paidMinutes: 60, feeUah: 40 });
  });
});

describe("sessions repository on the real database", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const hash = "test-session-hash";
  let userId = 0;
  let vehicleId = 0;
  let siteId = 0;

  async function clean() {
    await sql`DELETE FROM parking_sessions WHERE user_id IN (SELECT id FROM users WHERE login = 'test-sess')`.execute(
      db,
    );
    await sql`DELETE FROM vehicles WHERE plate_hash = ${hash}`.execute(db);
    await sql`DELETE FROM users WHERE login = 'test-sess'`.execute(db);
  }

  beforeAll(async () => {
    await clean();
    const u = await sql<{ id: string }>`
      INSERT INTO users (login, role, name_enc) VALUES ('test-sess', 'driver', 'x')
      RETURNING id::text AS id`.execute(db);
    userId = Number(u.rows[0]!.id);
    const v = await sql<{ id: string }>`
      INSERT INTO vehicles (plate_hash, plate_enc) VALUES (${hash}, 'x') RETURNING id::text AS id`.execute(
      db,
    );
    vehicleId = Number(v.rows[0]!.id);
    await sql`INSERT INTO user_vehicles (user_id, vehicle_id, role, is_active)
              VALUES (${userId}, ${vehicleId}, 'OWNER', true)`.execute(db);
    const s = await sql<{ id: string }>`
      SELECT id::text AS id FROM parking_sites WHERE tariff_zone_id IS NOT NULL ORDER BY id LIMIT 1`.execute(
      db,
    );
    siteId = Number(s.rows[0]!.id);
  });
  afterAll(async () => {
    await clean();
    await db.destroy();
  });

  it("allows one active session per vehicle and completes it once", async () => {
    const repo = createSessionsRepo(db);
    expect(await repo.resolveVehicle(userId, undefined)).toBe(vehicleId);
    expect(await repo.resolveVehicle(userId, vehicleId + 999)).toBeNull();

    const site = await repo.findSite(siteId);
    expect(site?.tariff?.rateUahPerHour).toBeGreaterThan(0);

    const startedAt = new Date("2026-06-10T10:00:00Z");
    const first = await repo.create({ userId, vehicleId, siteId, startedAt });
    expect(first.status).toBe("created");
    expect(await repo.create({ userId, vehicleId, siteId, startedAt })).toEqual({ status: "busy" });
    expect(await repo.listActive(userId)).toHaveLength(1);

    const id = (first as { session: SessionRow }).session.id;
    const stoppedAt = new Date("2026-06-10T11:00:00Z");
    const done = await repo.complete(id, stoppedAt, 45);
    expect(done).toMatchObject({ status: "COMPLETED", feeUah: 45 });
    expect(await repo.complete(id, stoppedAt, 99)).toBeNull(); // already completed
    expect((await repo.get(id))!.feeUah).toBe(45);
    expect(await repo.listActive(userId)).toEqual([]);

    // the vehicle is free again
    expect((await repo.create({ userId, vehicleId, siteId, startedAt: stoppedAt })).status).toBe(
      "created",
    );
  });
});
