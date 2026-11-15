import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { DataProtector } from "../../security/crypto.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import type { SiteTariff, SiteWithTariff } from "../sessions/repo.js";
import { createVehiclesRepo } from "../vehicles/repo.js";
import {
  createInspectorRepo,
  type ActiveSessionRow,
  type FineRow,
  type InspectorRepo,
} from "./repo.js";
import { createInspectorService } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

const protector = new DataProtector("ab".repeat(32), "s".repeat(32));
const kyiv = (iso: string) => new Date(`${iso}+03:00`);

const tariff: SiteTariff = {
  rateUahPerHour: 40,
  billingStepMin: 30,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
};
const site = (siteId: number, paid: boolean): SiteWithTariff => ({
  siteId,
  name: `Майданчик ${siteId}`,
  address: null,
  zone: paid ? "II" : null,
  zoneName: paid ? "II зона" : null,
  tariff: paid ? tariff : null,
});
const SITES = [site(10, true), site(11, false), site(12, true)];

/** In-memory repository with the same rules as the SQL. */
function memoryRepo() {
  const vehicles = new Map<string, number>();
  const sessions: (ActiveSessionRow & { vehicleId: number })[] = [];
  const fines: (FineRow & { inspectorId: number })[] = [];
  const plates = new Map<number, string>();
  const repo: InspectorRepo = {
    findVehicle: async (hash) => vehicles.get(hash) ?? null,
    ensureVehicle: async (hash) => {
      if (!vehicles.has(hash)) vehicles.set(hash, vehicles.size + 1);
      return vehicles.get(hash)!;
    },
    activeSessions: async (vehicleId) => sessions.filter((s) => s.vehicleId === vehicleId),
    expiredAtSite: async (siteId, now, limit) =>
      sessions
        .filter((s) => s.siteId === siteId && s.paidUntil < now)
        .sort((a, b) => a.paidUntil.getTime() - b.paidUntil.getTime())
        .slice(0, limit)
        .map((s) => ({
          sessionId: s.id,
          plateEnc: protector.encrypt(plates.get(s.vehicleId)!),
          startedAt: s.startedAt,
          paidUntil: s.paidUntil,
          fined: fines.some(
            (f) => f.vehicleId === s.vehicleId && f.siteId === siteId && f.issuedAt >= s.paidUntil,
          ),
        })),
    unpaidFineCount: async (vehicleId) =>
      fines.filter((f) => f.vehicleId === vehicleId && f.status === "ISSUED").length,
    countFinesSince: async (vehicleId, since) =>
      fines.filter((f) => f.vehicleId === vehicleId && f.issuedAt >= since).length,
    createFine: async (input) => {
      const exists = fines.some(
        (f) =>
          f.vehicleId === input.vehicleId && f.siteId === input.siteId && f.issuedAt > input.since,
      );
      if (exists) return null;
      const fine = {
        id: fines.length + 1,
        vehicleId: input.vehicleId,
        inspectorId: input.inspectorId,
        siteId: input.siteId,
        siteName: `Майданчик ${input.siteId}`,
        issuedAt: input.issuedAt,
        dueAt: input.dueAt,
        amountUah: input.amountUah,
        status: "ISSUED" as const,
        note: input.note,
      };
      fines.push(fine);
      return fine;
    },
  };
  /** Registers a vehicle with a running session (paid until 12:00 unless said otherwise). */
  const park = (plate: string, siteId: number, paidUntil = kyiv("2026-06-10T12:00:00")) => {
    const id = vehicles.size + 1;
    vehicles.set(protector.plateHash(plate), id);
    plates.set(id, plate);
    sessions.push({
      id: sessions.length + 1,
      vehicleId: id,
      siteId,
      siteName: `Майданчик ${siteId}`,
      startedAt: kyiv("2026-06-10T09:00:00"),
      paidUntil,
    });
  };
  return { repo, park, fines, vehicles, sessions };
}

function setup(at = "2026-06-10T10:00:00") {
  const memory = memoryRepo();
  const clock = { now: kyiv(at) };
  const service = createInspectorService({
    repo: memory.repo,
    protector,
    findSite: async (id) => SITES.find((s) => s.siteId === id) ?? null,
    holidays: async () => [],
    now: () => clock.now,
  });
  return { service, clock, ...memory };
}

describe("checking a plate", () => {
  it("an unknown plate has no session: NOT_PAID, not registered", async () => {
    const { service } = setup();
    expect(await service.check({ plate: "AA0001BB" })).toMatchObject({
      plate: "AA0001BB",
      verdict: "NOT_PAID",
      vehicleRegistered: false,
      activeSessions: [],
      unpaidFines: 0,
    });
  });

  it("a car with a running session is PAID, and the plate may be typed in Cyrillic", async () => {
    const { service, park } = setup();
    park("KA1234BM", 10);
    const result = await service.check({ plate: "ка 1234 вм" });
    expect(result).toMatchObject({ plate: "KA1234BM", verdict: "PAID", vehicleRegistered: true });
    expect(result.activeSessions).toHaveLength(1);
  });

  it("a session whose paid time has run out does not cover the car", async () => {
    const { service, clock, park } = setup("2026-06-10T10:00:00");
    park("KA1234BM", 10, kyiv("2026-06-10T10:30:00"));
    expect((await service.check({ plate: "KA1234BM", siteId: 10 })).verdict).toBe("PAID");

    clock.now = kyiv("2026-06-10T10:31:00");
    const expired = await service.check({ plate: "KA1234BM", siteId: 10 });
    expect(expired.verdict).toBe("NOT_PAID");
    expect(expired.activeSessions[0]).toMatchObject({
      expired: true,
      paidUntil: kyiv("2026-06-10T10:30:00").toISOString(),
    });
    // the same without a site
    expect((await service.check({ plate: "KA1234BM" })).verdict).toBe("NOT_PAID");
  });

  it("an expired car may be fined, and paying for more time takes the fine away", async () => {
    const { service, clock, park, sessions } = setup("2026-06-10T10:00:00");
    park("KA1234BM", 10, kyiv("2026-06-10T10:30:00"));
    clock.now = kyiv("2026-06-10T11:00:00");
    await expect(service.issueFine(7, { plate: "KA1234BM", siteId: 10 })).resolves.toMatchObject({
      amountUah: 400,
    });
    // an extension moves the end time: the next check says PAID again
    sessions[0]!.paidUntil = kyiv("2026-06-10T12:00:00");
    expect((await service.check({ plate: "KA1234BM", siteId: 10 })).verdict).toBe("PAID");
  });

  it("with a site, only a session at that site counts", async () => {
    const { service, park } = setup();
    park("KA1234BM", 10);
    expect((await service.check({ plate: "KA1234BM", siteId: 10 })).verdict).toBe("PAID");
    expect((await service.check({ plate: "KA1234BM", siteId: 12 })).verdict).toBe("NOT_PAID");
  });

  it("is NOT_REQUIRED at a free site and outside paid hours", async () => {
    const { service, clock } = setup();
    expect((await service.check({ plate: "AA0001BB", siteId: 11 })).verdict).toBe("NOT_REQUIRED");
    clock.now = kyiv("2026-06-10T22:00:00");
    expect((await service.check({ plate: "AA0001BB", siteId: 10 })).verdict).toBe("NOT_REQUIRED");
  });

  it("rejects an invalid plate and an unknown site", async () => {
    const { service } = setup();
    await expect(service.check({ plate: "!" })).rejects.toMatchObject({ code: "invalid_plate" });
    await expect(service.check({ plate: "AA0001BB", siteId: 999 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("writing a fine", () => {
  it("the fine grows with the fines the car got in the last 12 months", async () => {
    const { service, vehicles, fines } = setup();
    const old = (months: number, id: number) => ({
      id,
      vehicleId: 1,
      inspectorId: 7,
      siteId: 11,
      siteName: "Майданчик 11",
      issuedAt: new Date(Date.parse("2026-06-10T10:00:00+03:00") - months * 30 * 24 * 3600 * 1000),
      dueAt: new Date(),
      amountUah: 400,
      status: "PAID" as const,
      note: null,
    });
    vehicles.set(protector.plateHash("AA0001BB"), 1);

    // one earlier fine: still 400 (the 1st and the 2nd cost the same)
    fines.push(old(2, 1));
    expect(await service.check({ plate: "AA0001BB", siteId: 10 })).toMatchObject({
      priorFines: 1,
      nextFineUah: 400,
    });

    // two earlier fines inside the year: the third costs 600
    fines.push(old(5, 2));
    const check = await service.check({ plate: "AA0001BB", siteId: 10 });
    expect(check).toMatchObject({ priorFines: 2, nextFineUah: 600 });
    const third = await service.issueFine(7, { plate: "AA0001BB", siteId: 10 });
    expect(third.amountUah).toBe(600);

    // a fine older than 12 months does not count
    fines.push(old(14, 9));
    expect((await service.check({ plate: "AA0001BB", siteId: 12 })).priorFines).toBe(3);
  });

  it("fines an unpaid car, creating an ownerless vehicle for an unknown plate", async () => {
    const { service, vehicles, fines } = setup();
    const fine = await service.issueFine(7, {
      plate: "aa 0001 bb",
      siteId: 10,
      note: " без оплати ",
    });
    expect(fine).toMatchObject({
      plate: "AA0001BB",
      site: { id: 10 },
      amountUah: 400,
      status: "ISSUED",
      note: "без оплати",
    });
    expect(Date.parse(fine.dueAt) - Date.parse(fine.issuedAt)).toBe(30 * 24 * 3600 * 1000);
    expect(vehicles.size).toBe(1);
    expect(fines[0]!.inspectorId).toBe(7);
    // the next check shows the unpaid fine
    expect((await service.check({ plate: "AA0001BB" })).unpaidFines).toBe(1);
  });

  it("does not fine a paid car or a car where parking is free", async () => {
    const { service, park, clock } = setup();
    park("KA1234BM", 10);
    await expect(service.issueFine(7, { plate: "KA1234BM", siteId: 10 })).rejects.toMatchObject({
      statusCode: 409,
      code: "no_violation",
    });
    await expect(service.issueFine(7, { plate: "AA0001BB", siteId: 11 })).rejects.toMatchObject({
      code: "no_violation",
    });
    clock.now = kyiv("2026-06-10T23:00:00");
    await expect(service.issueFine(7, { plate: "AA0001BB", siteId: 10 })).rejects.toMatchObject({
      code: "no_violation",
    });
  });

  it("does not fine the same car twice for the same site within a day", async () => {
    const { service, clock } = setup();
    await service.issueFine(7, { plate: "AA0001BB", siteId: 10 });
    await expect(service.issueFine(8, { plate: "AA0001BB", siteId: 10 })).rejects.toMatchObject({
      statusCode: 409,
      code: "fine_exists",
    });
    // another site is a separate violation
    await expect(service.issueFine(7, { plate: "AA0001BB", siteId: 12 })).resolves.toBeTruthy();
    // and a day later the same site may be fined again
    clock.now = kyiv("2026-06-11T10:30:00");
    await expect(service.issueFine(7, { plate: "AA0001BB", siteId: 10 })).resolves.toBeTruthy();
  });
});

describe("cars past their paid time at a site", () => {
  it("lists only the cars of this site whose time has run out, the longest overdue first", async () => {
    const { service, park } = setup("2026-06-10T10:00:00");
    park("AA1111AA", 10, kyiv("2026-06-10T09:40:00")); // 20 min overdue
    park("BB2222BB", 10, kyiv("2026-06-10T09:10:00")); // 50 min overdue
    park("CC3333CC", 10, kyiv("2026-06-10T11:00:00")); // still paid
    park("DD4444DD", 12, kyiv("2026-06-10T08:00:00")); // another site
    const { site, cars } = await service.expired(10);
    expect(site).toMatchObject({ id: 10 });
    expect(cars.map((c) => [c.plate, c.overdueMin])).toEqual([
      ["BB2222BB", 50],
      ["AA1111AA", 20],
    ]);
    expect(cars.every((c) => c.fined === false)).toBe(true);
  });

  it("marks a car that was already fined after its time ended", async () => {
    const { service, park } = setup("2026-06-10T10:00:00");
    park("AA1111AA", 10, kyiv("2026-06-10T09:00:00"));
    park("BB2222BB", 10, kyiv("2026-06-10T09:00:00"));
    await service.issueFine(7, { plate: "AA1111AA", siteId: 10 });
    const { cars } = await service.expired(10);
    expect(Object.fromEntries(cars.map((c) => [c.plate, c.fined]))).toEqual({
      AA1111AA: true,
      BB2222BB: false,
    });
  });

  it("is empty for free parking and refuses an unknown site", async () => {
    const { service, park } = setup("2026-06-10T10:00:00");
    park("AA1111AA", 11, kyiv("2026-06-10T08:00:00"));
    expect((await service.expired(11)).cars).toEqual([]);
    await expect(service.expired(999)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("inspector API", () => {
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
    buildApp({ corsOrigins: [], checkDb: async () => undefined, auth, inspector: setup().service });

  it("only an inspector may check plates and write fines", async () => {
    const a = await app();
    const check = { method: "GET", url: "/inspector/check?plate=AA0001BB" } as const;
    const fine = {
      method: "POST",
      url: "/inspector/fines",
      payload: { plate: "AA0001BB", siteId: 10 },
    } as const;
    for (const request of [check, fine]) {
      expect((await a.inject(request)).statusCode).toBe(401);
      expect((await a.inject({ ...request, headers: as("driver") })).statusCode).toBe(403);
      expect((await a.inject({ ...request, headers: as("admin") })).statusCode).toBe(403);
    }
    expect((await a.inject({ ...check, headers: as("inspector") })).statusCode).toBe(200);
    expect((await a.inject({ ...fine, headers: as("inspector") })).statusCode).toBe(201);
  });

  it("lists overdue cars for an inspector only", async () => {
    const memory = setup("2026-06-10T10:00:00");
    memory.park("AA1111AA", 10, kyiv("2026-06-10T09:30:00"));
    const a = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth,
      inspector: memory.service,
    });
    const url = "/inspector/sites/10/expired";
    expect((await a.inject({ method: "GET", url })).statusCode).toBe(401);
    expect((await a.inject({ method: "GET", url, headers: as("driver") })).statusCode).toBe(403);
    const ok = await a.inject({ method: "GET", url, headers: as("inspector") });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().cars).toEqual([
      expect.objectContaining({ plate: "AA1111AA", overdueMin: 30, fined: false }),
    ]);
    const missing = await a.inject({
      method: "GET",
      url: "/inspector/sites/999/expired",
      headers: as("inspector"),
    });
    expect(missing.statusCode).toBe(404);
  });

  it("validates the input", async () => {
    const a = await app();
    const get = (url: string) => a.inject({ method: "GET", url, headers: as("inspector") });
    expect((await get("/inspector/check")).statusCode).toBe(400);
    expect((await get("/inspector/check?plate=!")).json().code).toBe("invalid_plate");
    expect((await get("/inspector/check?plate=AA0001BB&siteId=abc")).statusCode).toBe(400);
    const bad = await a.inject({
      method: "POST",
      url: "/inspector/fines",
      headers: as("inspector"),
      payload: { plate: "AA0001BB" },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("does not reveal who owns a car", async () => {
    const a = await app();
    const res = await a.inject({
      method: "GET",
      url: "/inspector/check?plate=AA0001BB",
      headers: as("inspector"),
    });
    expect(Object.keys(res.json()).sort()).toEqual(
      [
        "activeSessions",
        "checkedAt",
        "nextFineUah",
        "plate",
        "priorFines",
        "site",
        "unpaidFines",
        "vehicleRegistered",
        "verdict",
      ].sort(),
    );
  });
});

describe("inspector repository on the real database", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const hashes = ["test-insp-hash-a", "test-insp-hash-b"];
  let inspectorId = 0;
  let driverA = 0;
  let driverB = 0;
  let siteId = 0;

  async function clean() {
    await sql`DELETE FROM fines WHERE vehicle_id IN (SELECT id FROM vehicles WHERE plate_hash = ANY(${sql.val(hashes)}))`.execute(
      db,
    );
    await sql`DELETE FROM parking_sessions WHERE vehicle_id IN (SELECT id FROM vehicles WHERE plate_hash = ANY(${sql.val(hashes)}))`.execute(
      db,
    );
    await sql`DELETE FROM vehicles WHERE plate_hash = ANY(${sql.val(hashes)})`.execute(db);
    await sql`DELETE FROM users WHERE login LIKE 'test-insp-%'`.execute(db);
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
    inspectorId = await makeUser("test-insp-1", "inspector");
    driverA = await makeUser("test-insp-a", "driver");
    driverB = await makeUser("test-insp-b", "driver");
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

  it("writes a fine once, and the first driver to register the plate becomes its owner", async () => {
    const repo = createInspectorRepo(db);
    const vehicleId = await repo.ensureVehicle(hashes[0]!, "v1:x");
    expect(await repo.ensureVehicle(hashes[0]!, "v1:other")).toBe(vehicleId);
    expect(await repo.findVehicle(hashes[0]!)).toBe(vehicleId);

    const issuedAt = new Date("2026-06-10T10:00:00Z");
    const input = {
      vehicleId,
      inspectorId,
      siteId,
      issuedAt,
      dueAt: new Date("2026-07-10T10:00:00Z"),
      amountUah: 400,
      note: null,
      since: new Date("2026-06-09T10:00:00Z"),
    };
    const fine = await repo.createFine(input);
    expect(fine).toMatchObject({ amountUah: 400, status: "ISSUED", vehicleId });
    expect(await repo.createFine(input)).toBeNull(); // the same violation again
    expect(await repo.unpaidFineCount(vehicleId)).toBe(1);
    expect(await repo.countFinesSince(vehicleId, new Date("2026-01-01T00:00:00Z"))).toBe(1);
    expect(await repo.countFinesSince(vehicleId, new Date("2027-01-01T00:00:00Z"))).toBe(0);

    // The plate had no owner: driver A claims it, driver B is then refused.
    const garage = createVehiclesRepo(db);
    expect(await garage.add(driverA, hashes[0]!, "v1:mine")).toMatchObject({
      status: "created",
      vehicle: { role: "OWNER", active: true },
    });
    expect(await garage.add(driverB, hashes[0]!, "v1:mine")).toEqual({ status: "taken" });
    expect(await garage.add(driverA, hashes[0]!, "v1:mine")).toEqual({ status: "duplicate" });
  });
  it("lists the cars of a site whose paid time ended, and tells which were fined", async () => {
    const repo = createInspectorRepo(db);
    const now = new Date("2026-06-10T12:00:00Z");
    const overdue = await repo.ensureVehicle(hashes[0]!, "v1:overdue");
    const paid = await repo.ensureVehicle(hashes[1]!, "v1:paid");
    // an earlier test may have created these vehicles with other data
    await sql`UPDATE vehicles SET plate_enc = 'v1:overdue' WHERE id = ${overdue}`.execute(db);
    await sql`UPDATE vehicles SET plate_enc = 'v1:paid' WHERE id = ${paid}`.execute(db);
    const insert = (vehicleId: number, paidUntil: Date) =>
      sql`INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, status, paid_until, fee_uah)
          VALUES (${driverA}, ${vehicleId}, ${siteId}, ${new Date("2026-06-10T09:00:00Z")}, 'ACTIVE', ${paidUntil}, 40)`.execute(
        db,
      );
    await insert(overdue, new Date("2026-06-10T11:00:00Z")); // ended an hour ago
    await insert(paid, new Date("2026-06-10T13:00:00Z")); // still paid

    const before = (await repo.expiredAtSite(siteId, now, 10)).filter(
      (r) => r.plateEnc === "v1:overdue" || r.plateEnc === "v1:paid",
    );
    expect(before).toEqual([expect.objectContaining({ plateEnc: "v1:overdue", fined: false })]);

    await repo.createFine({
      vehicleId: overdue,
      inspectorId,
      siteId,
      issuedAt: new Date("2026-06-10T11:30:00Z"),
      dueAt: new Date("2026-07-10T11:30:00Z"),
      amountUah: 400,
      note: null,
      since: new Date("2026-06-10T11:30:00Z"), // an earlier test fine does not count as a repeat
    });
    const after = (await repo.expiredAtSite(siteId, now, 10)).find(
      (r) => r.plateEnc === "v1:overdue",
    );
    expect(after).toMatchObject({ fined: true });
  });
});
