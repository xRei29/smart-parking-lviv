import { HaversineProvider, type DistanceProvider } from "@smart-parking/domain";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { FallbackDistanceProvider } from "./distance/fallback.js";
import type { CandidateRow, PlansRepo } from "./repo.js";
import { createPlansService } from "./service.js";

const paidWindows = [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }];

function row(id: number, lat: number, lng: number, paid: boolean): CandidateRow {
  return {
    id,
    siteId: id,
    lat,
    lng,
    siteName: `Майданчик ${id}`,
    address: null,
    zone: paid ? "I" : null,
    zoneName: paid ? "I зона" : null,
    tariff: paid
      ? { code: "I", rateUahPerHour: 45, billingStepMin: 30, paidWindows, maxStayMin: null }
      : null,
    occupancy: null,
  };
}

// Stops near the Market Square.
const stops = [
  { label: "Ратуша", lat: 49.8419, lng: 24.0315, dwellMin: 60 },
  { label: "Опера", lat: 49.844, lng: 24.026, dwellMin: 30 },
];

function fakeRepo(rows: CandidateRow[], saved: unknown[] = [], failSave = false): PlansRepo {
  return {
    holidays: async () => [],
    candidatesNear: async () => rows,
    saveRequest: async (request) => {
      if (failSave) throw new Error("db down");
      saved.push(request);
    },
  };
}

const broken: DistanceProvider = {
  walkMatrix: async () => {
    throw new Error("osrm down");
  },
  driveMatrix: async () => {
    throw new Error("osrm down");
  },
  walkRoute: async () => {
    throw new Error("osrm down");
  },
};

async function appWith(repo: PlansRepo, primary: DistanceProvider = new HaversineProvider()) {
  const plans = createPlansService({
    repo,
    createDistance: () => new FallbackDistanceProvider(primary, new HaversineProvider()),
  });
  return buildApp({ corsOrigins: [], checkDb: async () => undefined, plans });
}

const body = (extra: object = {}) => ({
  stops,
  arrivalAt: "2026-11-09T10:00:00+02:00",
  preferences: { valuePerMin: 1.5, maxWalkMin: 12 },
  ...extra,
});

describe("POST /plans", () => {
  const rows = [
    row(1, 49.8425, 24.029, true),
    row(2, 49.8433, 24.0285, false),
    row(3, 49.8445, 24.0275, true),
  ];

  it("returns a plan with explanation and meta", async () => {
    const app = await appWith(fakeRepo(rows));
    const res = await app.inject({ method: "POST", url: "/plans", payload: body() });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.plans).toHaveLength(1);
    const group = json.plans[0].groups[0];
    expect(group.stopIdx).toEqual([0, 1]);
    expect(group.why.length).toBeGreaterThanOrEqual(3);
    expect(group.why[0]).toMatch(/пішки/);
    expect(group.walkGeometry.type).toBe("LineString");
    expect(json.plans[0].totalCostUah).toBe(group.costUah);
    expect(json.meta).toMatchObject({ candidates: 3, degraded: false });
  });

  it("a higher value of time prefers a closer place", async () => {
    const app = await appWith(fakeRepo(rows));
    const pick = async (valuePerMin: number) => {
      const res = await app.inject({
        method: "POST",
        url: "/plans",
        payload: body({ preferences: { valuePerMin, maxWalkMin: 12 } }),
      });
      return res.json().plans.find((p: { label: string }) => p.label === "balanced").groups[0];
    };
    const patient = await pick(0.1);
    const busy = await pick(20);
    expect(busy.walkMin).toBeLessThanOrEqual(patient.walkMin);
    expect(patient.feeUah).toBeLessThanOrEqual(busy.feeUah);
  });

  it("splits distant stops into two parkings and explains the drive between them", async () => {
    const far = [
      { label: "Центр", lat: 49.8419, lng: 24.0315, dwellMin: 60 },
      { label: "пр. Червоної Калини", lat: 49.7939, lng: 24.0583, dwellMin: 60 },
    ];
    const near = [row(1, 49.8425, 24.029, false), row(2, 49.7945, 24.058, false)];
    const app = await appWith(fakeRepo(near));
    const res = await app.inject({ method: "POST", url: "/plans", payload: body({ stops: far }) });
    expect(res.statusCode).toBe(200);
    const plan = res.json().plans[0];
    expect(plan.groups.map((g: { stopIdx: number[] }) => g.stopIdx)).toEqual([[0], [1]]);
    expect(plan.groups[0].driveFromPreviousMin).toBeNull();
    expect(plan.groups[1].driveFromPreviousMin).toBeGreaterThan(0);
    expect(plan.groups[1].why[0]).toMatch(/Переїзд/);
    expect(plan.driveMinTotal).toBe(plan.groups[1].driveFromPreviousMin);
  });

  it("reports degraded when OSRM fails but still answers", async () => {
    const app = await appWith(fakeRepo(rows), broken);
    const res = await app.inject({ method: "POST", url: "/plans", payload: body() });
    expect(res.statusCode).toBe(200);
    expect(res.json().meta.degraded).toBe(true);
    expect(res.json().plans).toHaveLength(1);
  });

  it("answers with an empty list and a reason when nothing is near", async () => {
    const app = await appWith(fakeRepo([]));
    const res = await app.inject({ method: "POST", url: "/plans", payload: body() });
    expect(res.statusCode).toBe(200);
    expect(res.json().plans).toEqual([]);
    expect(res.json().meta.reason).toBe("no_candidates");
  });

  it("explains when no parking satisfies the walking limit", async () => {
    const app = await appWith(fakeRepo([row(9, 49.8, 24.1, true)]));
    const res = await app.inject({ method: "POST", url: "/plans", payload: body() });
    expect(res.json().meta.reason).toBe("no_feasible_parking");
  });

  it("logs the request, and a failing log does not break the answer", async () => {
    const saved: unknown[] = [];
    const ok = await appWith(fakeRepo(rows, saved));
    await ok.inject({ method: "POST", url: "/plans", payload: body() });
    expect(saved).toHaveLength(1);
    const failing = await appWith(fakeRepo(rows, [], true));
    const res = await failing.inject({ method: "POST", url: "/plans", payload: body() });
    expect(res.statusCode).toBe(200);
  });

  it("validates the request", async () => {
    const app = await appWith(fakeRepo(rows));
    const post = (payload: object) => app.inject({ method: "POST", url: "/plans", payload });

    expect((await post(body({ stops: [] }))).statusCode).toBe(400);
    expect((await post(body({ stops: Array(6).fill(stops[0]) }))).statusCode).toBe(400);
    expect((await post(body({ stops: [{ ...stops[0], lat: 120 }] }))).statusCode).toBe(400);
    expect((await post(body({ stops: [{ ...stops[0], dwellMin: 0 }] }))).statusCode).toBe(400);
    expect((await post(body({ arrivalAt: "yesterday" }))).statusCode).toBe(400);

    const far = await post(body({ stops: [{ ...stops[0], lat: 50.45, lng: 30.52 }] }));
    expect(far.statusCode).toBe(422);
    expect(far.json().code).toBe("outside_service_area");
  });

  it("limits anonymous requests per minute", async () => {
    const app = await appWith(fakeRepo(rows));
    let last = 200;
    for (let i = 0; i < 31; i++) {
      last = (await app.inject({ method: "POST", url: "/plans", payload: body() })).statusCode;
    }
    expect(last).toBe(429);
  });
});
