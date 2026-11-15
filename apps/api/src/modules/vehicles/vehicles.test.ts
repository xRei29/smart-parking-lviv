import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createDb } from "../../db/client.js";
import { DataProtector } from "../../security/crypto.js";
import type { AuthService, AuthUser } from "../auth/service.js";
import { createVehiclesRepo, type AddResult, type VehicleRow, type VehiclesRepo } from "./repo.js";
import { createVehiclesService, MAX_VEHICLES_PER_USER } from "./service.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

const protector = new DataProtector("ab".repeat(32), "s".repeat(32));

/** In-memory repository with the same rules as the SQL. */
function memoryRepo(): VehiclesRepo {
  const vehicles = new Map<string, { id: number; plateEnc: string }>();
  const links: { userId: number; vehicleId: number; active: boolean }[] = [];
  let nextId = 1;
  const rowsOf = (userId: number): VehicleRow[] =>
    links
      .filter((l) => l.userId === userId)
      .map((l) => ({
        id: l.vehicleId,
        plateEnc: [...vehicles.values()].find((v) => v.id === l.vehicleId)!.plateEnc,
        role: "OWNER" as const,
        active: l.active,
      }));
  return {
    list: async (userId) => rowsOf(userId),
    add: async (userId, hash, enc): Promise<AddResult> => {
      const known = vehicles.get(hash);
      if (known) {
        const mine = links.some((l) => l.userId === userId && l.vehicleId === known.id);
        return { status: mine ? "duplicate" : "taken" };
      }
      const vehicle = { id: nextId++, plateEnc: enc };
      vehicles.set(hash, vehicle);
      links.push({
        userId,
        vehicleId: vehicle.id,
        active: !links.some((l) => l.userId === userId),
      });
      return { status: "created", vehicle: rowsOf(userId).find((r) => r.id === vehicle.id)! };
    },
    setActive: async (userId, vehicleId) => {
      if (!links.some((l) => l.userId === userId && l.vehicleId === vehicleId)) return false;
      for (const l of links.filter((x) => x.userId === userId))
        l.active = l.vehicleId === vehicleId;
      return true;
    },
  };
}

describe("vehicles service", () => {
  it("normalizes the plate, encrypts it and activates the first vehicle", async () => {
    const service = createVehiclesService({ repo: memoryRepo(), protector });
    const first = await service.add(1, "ка 1234 вм");
    expect(first).toMatchObject({ plate: "KA1234BM", role: "OWNER", active: true });
    const second = await service.add(1, "AA0001BB");
    expect(second.active).toBe(false);
  });

  it("stores no readable plate", async () => {
    const repo = memoryRepo();
    const service = createVehiclesService({ repo, protector });
    await service.add(1, "KA1234BM");
    const [row] = await repo.list(1);
    expect(row!.plateEnc).not.toContain("KA1234BM");
  });

  it("rejects invalid plates", async () => {
    const service = createVehiclesService({ repo: memoryRepo(), protector });
    await expect(service.add(1, "A1")).rejects.toMatchObject({ code: "invalid_plate" });
  });

  it("refuses the same plate twice, in any spelling, and a plate of another user", async () => {
    const service = createVehiclesService({ repo: memoryRepo(), protector });
    await service.add(1, "KA1234BM");
    await expect(service.add(1, "КА 1234 ВМ")).rejects.toMatchObject({ code: "vehicle_exists" });
    await expect(service.add(2, "KA1234BM")).rejects.toMatchObject({
      statusCode: 409,
      code: "vehicle_taken",
    });
  });

  it("limits the garage size", async () => {
    const service = createVehiclesService({ repo: memoryRepo(), protector });
    for (let i = 0; i < MAX_VEHICLES_PER_USER; i++) await service.add(1, `AA000${i}BB`);
    await expect(service.add(1, "AA9999BB")).rejects.toMatchObject({ code: "vehicle_limit" });
  });

  it("switches the active vehicle, only among the user's own", async () => {
    const service = createVehiclesService({ repo: memoryRepo(), protector });
    const a = await service.add(1, "AA0001BB");
    const b = await service.add(1, "AA0002BB");
    const other = await service.add(2, "AA0003BB");
    const after = await service.activate(1, b.id);
    expect(after.find((v) => v.id === b.id)!.active).toBe(true);
    expect(after.find((v) => v.id === a.id)!.active).toBe(false);
    await expect(service.activate(1, other.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("vehicles API", () => {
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

  async function app() {
    const service = createVehiclesService({ repo: memoryRepo(), protector });
    return buildApp({ corsOrigins: [], checkDb: async () => undefined, auth, vehicles: service });
  }
  const as = (token: string) => ({ authorization: `Bearer ${token}` });

  it("requires a signed-in driver", async () => {
    const a = await app();
    expect((await a.inject({ method: "GET", url: "/vehicles" })).statusCode).toBe(401);
    const res = await a.inject({ method: "GET", url: "/vehicles", headers: as("inspector") });
    expect(res.statusCode).toBe(403);
  });

  it("adds and lists vehicles; every driver sees only their own", async () => {
    const a = await app();
    const created = await a.inject({
      method: "POST",
      url: "/vehicles",
      headers: as("driver1"),
      payload: { plate: "ка 1234 вм" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().vehicle).toMatchObject({ plate: "KA1234BM", active: true });

    const mine = await a.inject({ method: "GET", url: "/vehicles", headers: as("driver1") });
    expect(mine.json().vehicles).toHaveLength(1);
    const theirs = await a.inject({ method: "GET", url: "/vehicles", headers: as("driver2") });
    expect(theirs.json().vehicles).toEqual([]);
  });

  it("validates the body and reports conflicts in the common error format", async () => {
    const a = await app();
    const post = (token: string, payload: object) =>
      a.inject({ method: "POST", url: "/vehicles", headers: as(token), payload });
    expect((await post("driver1", {})).statusCode).toBe(400);
    expect((await post("driver1", { plate: "!!" })).json().code).toBe("invalid_plate");
    await post("driver1", { plate: "KA1234BM" });
    const conflict = await post("driver2", { plate: "KA1234BM" });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ code: "vehicle_taken", details: null });
  });

  it("activates a vehicle and returns the garage", async () => {
    const a = await app();
    const add = (plate: string) =>
      a.inject({ method: "POST", url: "/vehicles", headers: as("driver1"), payload: { plate } });
    await add("AA0001BB");
    const second = (await add("AA0002BB")).json().vehicle;
    const res = await a.inject({
      method: "POST",
      url: `/vehicles/${second.id}/activate`,
      headers: as("driver1"),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().vehicles.find((v: { id: number }) => v.id === second.id).active).toBe(true);
    const missing = await a.inject({
      method: "POST",
      url: "/vehicles/999/activate",
      headers: as("driver1"),
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe("vehicles repository on the real database", () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const logins = ["test-veh-a", "test-veh-b"];
  const hashes = ["test-hash-1", "test-hash-2"];
  const ids: number[] = [];

  async function clean() {
    await sql`DELETE FROM vehicles WHERE plate_hash = ANY(${sql.val(hashes)})`.execute(db);
    await sql`DELETE FROM users WHERE login = ANY(${sql.val(logins)})`.execute(db);
  }

  beforeAll(async () => {
    await clean();
    for (const login of logins) {
      const r = await sql<{ id: string }>`
        INSERT INTO users (login, role, name_enc) VALUES (${login}, 'driver', 'x')
        RETURNING id::text AS id`.execute(db);
      ids.push(Number(r.rows[0]!.id));
    }
  });
  afterAll(async () => {
    await clean();
    await db.destroy();
  });

  it("keeps one active vehicle, detects duplicates and foreign plates", async () => {
    const repo = createVehiclesRepo(db);
    const [a, b] = ids as [number, number];

    const first = await repo.add(a, hashes[0]!, "v1:enc1");
    expect(first).toMatchObject({ status: "created", vehicle: { active: true, role: "OWNER" } });
    const second = await repo.add(a, hashes[1]!, "v1:enc2");
    expect(second).toMatchObject({ status: "created", vehicle: { active: false } });

    expect(await repo.add(a, hashes[0]!, "v1:other")).toEqual({ status: "duplicate" });
    expect(await repo.add(b, hashes[0]!, "v1:other")).toEqual({ status: "taken" });

    const secondId = (second as Extract<AddResult, { status: "created" }>).vehicle.id;
    expect(await repo.setActive(a, secondId)).toBe(true);
    const list = await repo.list(a);
    expect(list.filter((v) => v.active).map((v) => v.id)).toEqual([secondId]);
    expect(await repo.setActive(b, secondId)).toBe(false);
    expect(await repo.list(b)).toEqual([]);
  });
});
