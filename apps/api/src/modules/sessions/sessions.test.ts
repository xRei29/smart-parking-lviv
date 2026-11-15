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
import { createSessionsService, EXPIRED_CLOSE_AFTER_MS } from "./service.js";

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

/** In-memory repository with the same rules as the SQL. */
function memoryRepo(options: { holidays?: string[] } = {}) {
  const sessions: SessionRow[] = [];
  const repo: SessionsRepo = {
    holidays: async () => options.holidays ?? [],
    findSite: async (id) => [paidSite, freeSite].find((s) => s.siteId === id) ?? null,
    resolveVehicle: async (userId) => (userId === 1 ? 100 : userId === 2 ? 200 : null),
    listActive: async (userId) =>
      sessions.filter((s) => s.userId === userId && s.status === "ACTIVE"),
    listCompleted: async (userId, limit) =>
      sessions
        .filter((s) => s.userId === userId && s.status === "COMPLETED")
        .sort((a, b) => b.stoppedAt!.getTime() - a.stoppedAt!.getTime())
        .slice(0, limit),
    get: async (id) => sessions.find((s) => s.id === id) ?? null,
    complete: async (id, stoppedAt) => {
      const s = sessions.find((x) => x.id === id);
      if (!s || s.status !== "ACTIVE") return null;
      Object.assign(s, { status: "COMPLETED", stoppedAt });
      return s;
    },
    closeExpired: async (userId, cutoff) => {
      for (const s of sessions) {
        if (s.userId === userId && s.status === "ACTIVE" && s.paidUntil! < cutoff) {
          Object.assign(s, { status: "COMPLETED", stoppedAt: s.paidUntil });
        }
      }
    },
  };
  /** A session that is already paid for (what a paid order leaves behind). */
  const addSession = (input: {
    userId?: number;
    siteId?: number;
    startedAt: Date;
    paidUntil: Date;
    feeUah: number;
  }) => {
    const site = [paidSite, freeSite].find((s) => s.siteId === (input.siteId ?? 10))!;
    const userId = input.userId ?? 1;
    const session: SessionRow = {
      ...site,
      id: sessions.length + 1,
      userId,
      vehicleId: userId === 1 ? 100 : 200,
      plateEnc: protector.encrypt("KA1234BM"),
      startedAt: input.startedAt,
      stoppedAt: null,
      status: "ACTIVE",
      feeUah: input.feeUah,
      paidUntil: input.paidUntil,
    };
    sessions.push(session);
    return session;
  };
  return { repo, addSession, sessions };
}

function setup(start: string, options: Parameters<typeof memoryRepo>[0] = {}) {
  const clock = { now: kyiv(start) };
  const memory = memoryRepo(options);
  const calls: number[] = [];
  const service = createSessionsService({
    repo: memory.repo,
    protector,
    beforeList: async (userId) => void calls.push(userId),
    now: () => clock.now,
  });
  return { service, clock, calls, ...memory };
}

describe("a paid session", () => {
  it("shows what was bought: paid until, the sum paid, and the paid and free stretches", async () => {
    const { service, addSession } = setup("2026-06-10T18:00:00");
    // 17:50-20:10 was paid for: 130 minutes are inside the paid window, the last 10 are free
    addSession({
      startedAt: kyiv("2026-06-10T17:50:00"),
      paidUntil: kyiv("2026-06-10T20:10:00"),
      feeUah: 100,
    });
    const [session] = await service.active(1);
    expect(session).toMatchObject({
      status: "ACTIVE",
      plate: "KA1234BM",
      feeUah: 100,
      expired: false,
      paidUntil: kyiv("2026-06-10T20:10:00").toISOString(),
    });
    expect(session!.site).toMatchObject({ id: 10, zone: "II", rateUahPerHour: 40 });
    expect(session!.quote).toMatchObject({ paidMinutes: 130, billedMinutes: 150 });
    expect(session!.quote.intervals.map((i) => i.paid)).toEqual([true, false]);
  });

  it("is expired when the paid time has run out but the session is still active", async () => {
    const { service, clock, addSession } = setup("2026-06-10T17:00:00");
    addSession({
      startedAt: kyiv("2026-06-10T16:00:00"),
      paidUntil: kyiv("2026-06-10T17:30:00"),
      feeUah: 60,
    });
    expect((await service.active(1))[0]!.expired).toBe(false);
    clock.now = kyiv("2026-06-10T17:31:00");
    expect((await service.active(1))[0]!.expired).toBe(true);
  });

  it("is over, not just expired, half an hour after the paid time ended", async () => {
    const { service, clock, addSession } = setup("2026-06-10T17:00:00");
    addSession({
      startedAt: kyiv("2026-06-10T16:00:00"),
      paidUntil: kyiv("2026-06-10T17:30:00"),
      feeUah: 60,
    });
    clock.now = new Date(kyiv("2026-06-10T17:30:00").getTime() + EXPIRED_CLOSE_AFTER_MS - 1000);
    expect(await service.active(1)).toHaveLength(1);
    clock.now = new Date(kyiv("2026-06-10T17:30:00").getTime() + EXPIRED_CLOSE_AFTER_MS + 1000);
    expect(await service.active(1)).toEqual([]);
    const [done] = await service.history(1);
    expect(done).toMatchObject({
      status: "COMPLETED",
      stoppedAt: kyiv("2026-06-10T17:30:00").toISOString(),
    });
  });

  it("first adds the paid time that was not added yet, whenever sessions are listed", async () => {
    const { service, calls } = setup("2026-06-10T17:00:00");
    await service.active(1);
    await service.history(1);
    expect(calls).toEqual([1, 1]);
  });
});

describe("ending a session early", () => {
  it("frees the place, keeps what was paid, and is idempotent", async () => {
    const { service, clock, addSession } = setup("2026-06-10T17:00:00");
    const { id } = addSession({
      startedAt: kyiv("2026-06-10T16:30:00"),
      paidUntil: kyiv("2026-06-10T19:30:00"),
      feeUah: 120,
    });
    clock.now = kyiv("2026-06-10T17:10:00");
    const first = await service.stop(1, id);
    expect(first).toMatchObject({ status: "COMPLETED", feeUah: 120 }); // nothing is returned
    expect(first.stoppedAt).toBe(kyiv("2026-06-10T17:10:00").toISOString());
    clock.now = kyiv("2026-06-10T23:00:00");
    expect(await service.stop(1, id)).toEqual(first);
    expect(await service.active(1)).toEqual([]);
  });

  it("hides sessions of other users", async () => {
    const { service, addSession } = setup("2026-06-10T17:00:00");
    const { id } = addSession({
      startedAt: kyiv("2026-06-10T16:30:00"),
      paidUntil: kyiv("2026-06-10T19:30:00"),
      feeUah: 120,
    });
    await expect(service.stop(2, id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.stop(1, 999)).rejects.toMatchObject({ statusCode: 404 });
    expect(await service.active(2)).toEqual([]);
  });
});

describe("history", () => {
  it("lists completed sessions, newest first, only the user's own", async () => {
    const { service, clock, addSession } = setup("2026-06-10T10:00:00");
    const first = addSession({
      startedAt: kyiv("2026-06-10T09:00:00"),
      paidUntil: kyiv("2026-06-10T11:00:00"),
      feeUah: 80,
    });
    const second = addSession({
      startedAt: kyiv("2026-06-10T12:00:00"),
      paidUntil: kyiv("2026-06-10T13:00:00"),
      feeUah: 40,
    });
    const other = addSession({
      userId: 2,
      startedAt: kyiv("2026-06-10T09:00:00"),
      paidUntil: kyiv("2026-06-10T11:00:00"),
      feeUah: 80,
    });
    clock.now = kyiv("2026-06-10T10:30:00");
    await service.stop(1, first.id);
    clock.now = kyiv("2026-06-10T12:30:00");
    await service.stop(1, second.id);
    await service.stop(2, other.id);

    const history = await service.history(1);
    expect(history.map((s) => s.id)).toEqual([second.id, first.id]);
    expect(history.every((s) => s.status === "COMPLETED")).toBe(true);
    expect(history[0]).toMatchObject({ feeUah: 40 });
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

  it("a night and a holiday are free", async () => {
    const night = setup("2026-06-10T21:00:00");
    expect((await night.service.quote({ siteId: 10, durationMin: 600 })).quote.feeUah).toBe(0);
    const holiday = setup("2026-06-10T10:00:00", { holidays: ["2026-06-10"] });
    expect((await holiday.service.quote({ siteId: 10, durationMin: 240 })).quote.feeUah).toBe(0);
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

  async function app() {
    const s = setup("2026-06-10T17:50:00");
    const instance = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      sessions: s.service,
    });
    return { app: instance, ...s };
  }

  it("lists the active session and ends it early", async () => {
    const { app: a, addSession } = await app();
    const { id } = addSession({
      startedAt: kyiv("2026-06-10T17:50:00"),
      paidUntil: kyiv("2026-06-10T19:50:00"),
      feeUah: 80,
    });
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
    expect(stopped.json().session).toMatchObject({ status: "COMPLETED", feeUah: 80 });
  });

  it("has no way to start a session without paying: that is an order", async () => {
    const { app: a } = await app();
    const res = await a.inject({
      method: "POST",
      url: "/sessions",
      headers: as("driver1"),
      payload: { siteId: 10 },
    });
    expect(res.statusCode).toBe(404);
  });

  it("protects every endpoint and validates input", async () => {
    const { app: a } = await app();
    for (const [method, url] of [
      ["GET", "/sessions/active"],
      ["GET", "/sessions/quote?siteId=10&durationMin=60"],
      ["POST", "/sessions/1/stop"],
    ] as const) {
      expect((await a.inject({ method, url })).statusCode).toBe(401);
      expect((await a.inject({ method, url, headers: as("inspector") })).statusCode).toBe(403);
    }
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

  const insertSession = async (startedAt: Date, paidUntil: Date) =>
    Number(
      (
        await sql<{ id: string }>`
          INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, status,
                                        paid_until, fee_uah)
          VALUES (${userId}, ${vehicleId}, ${siteId}, ${startedAt}, 'ACTIVE', ${paidUntil}, 45)
          RETURNING id::text AS id`.execute(db)
      ).rows[0]!.id,
    );

  it("reads the paid time, completes a session once and keeps the sum paid", async () => {
    const repo = createSessionsRepo(db);
    expect(await repo.resolveVehicle(userId, undefined)).toBe(vehicleId);
    expect(await repo.resolveVehicle(userId, vehicleId + 999)).toBeNull();
    const site = await repo.findSite(siteId);
    expect(site?.tariff?.rateUahPerHour).toBeGreaterThan(0);

    const startedAt = new Date("2026-06-10T10:00:00Z");
    const paidUntil = new Date("2026-06-10T12:00:00Z");
    const id = await insertSession(startedAt, paidUntil);
    const [active] = await repo.listActive(userId);
    expect(active).toMatchObject({ id, feeUah: 45, paidUntil, status: "ACTIVE" });

    const done = await repo.complete(id, new Date("2026-06-10T11:00:00Z"));
    expect(done).toMatchObject({ status: "COMPLETED", feeUah: 45 });
    expect(await repo.complete(id, new Date("2026-06-10T11:30:00Z"))).toBeNull(); // already done
    expect(await repo.listActive(userId)).toEqual([]);
  });

  it("closes a session only when its paid time ended before the cutoff", async () => {
    const repo = createSessionsRepo(db);
    const id = await insertSession(
      new Date("2026-06-10T10:00:00Z"),
      new Date("2026-06-10T12:00:00Z"),
    );
    await repo.closeExpired(userId, new Date("2026-06-10T11:59:00Z"));
    expect(await repo.listActive(userId)).toHaveLength(1);
    await repo.closeExpired(userId, new Date("2026-06-10T12:30:00Z"));
    expect(await repo.listActive(userId)).toEqual([]);
    expect(await repo.get(id)).toMatchObject({
      status: "COMPLETED",
      stoppedAt: new Date("2026-06-10T12:00:00Z"),
    });
  });
});
