import { HaversineProvider, type DistanceProvider } from "@smart-parking/domain";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { FallbackDistanceProvider } from "./distance/fallback.js";
import type { CandidateRow, PlansRepo } from "./repo.js";
import { candidateRadiusM, createPlansService, splitReason } from "./service.js";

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
    expect(group.why[0].code).toBe("walk_multi");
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
    // the first line says why a second parking is needed, then comes the drive between them
    expect(plan.groups[1].why[0].code).toMatch(/^split_/);
    expect(plan.groups[1].why.map((r: { code: string }) => r.code)).toContain(
      "drive_from_previous",
    );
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

describe("one parking first (the walking limit decides)", () => {
  const A = { label: "A", lat: 49.8419, lng: 24.0315, dwellMin: 60 };
  /** About 600 m east of A (1 degree of longitude is ~71.8 km here). */
  const B = { ...A, label: "B", lng: 24.0315 + 0.0084 };
  /** About 2.4 km east of A. */
  const FAR = { ...A, label: "Далеко", lng: 24.0315 + 0.0334 };

  const midpoint = (x: typeof A, y: typeof A) => ({
    lat: (x.lat + y.lat) / 2,
    lng: (x.lng + y.lng) / 2,
  });
  /** A free place next to each stop and one halfway between them. */
  const places = (x: typeof A, y: typeof A) => [
    row(1, x.lat, x.lng + 0.0002, false),
    row(2, y.lat, y.lng - 0.0002, false),
    row(3, midpoint(x, y).lat, midpoint(x, y).lng, false),
  ];
  const ask = async (stopsList: (typeof A)[], rows: CandidateRow[], maxWalkMin?: number) => {
    const app = await appWith(fakeRepo(rows));
    const res = await app.inject({
      method: "POST",
      url: "/plans",
      payload: {
        stops: stopsList,
        arrivalAt: "2026-11-09T11:00:00+02:00",
        ...(maxWalkMin ? { preferences: { valuePerMin: 1.5, maxWalkMin } } : {}),
      },
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  };

  it("two stops 600 m apart get ONE parking, with the reason in words", async () => {
    const json = await ask([A, B], places(A, B));
    const plan = json.plans.find((p: { label: string }) => p.label === "balanced");
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].stopIdx).toEqual([0, 1]);
    const many = plan.groups[0].why.find((r: { code: string }) => r.code === "one_parking_many");
    expect(many.params.count).toBe(2);
    expect(json.meta.walkLimitMin).toBe(15); // the default limit
  });

  it("two stops 2.4 km apart get TWO parkings and the answer says why", async () => {
    const json = await ask([A, FAR], places(A, FAR));
    const plan = json.plans.find((p: { label: string }) => p.label === "balanced");
    expect(plan.groups.map((g: { stopIdx: number[] }) => g.stopIdx)).toEqual([[0], [1]]);
    const [split] = plan.groups[1].why;
    expect(split.code).toBe("split_over_limit");
    expect(split.params).toMatchObject({ from: "A", to: "Далеко", limit: 15 });
    expect(split.params.leg).toBeGreaterThan(15);
  });

  it("every variant of one answer has the same number of parkings", async () => {
    const json = await ask([A, B], places(A, B));
    const counts = json.plans.map((p: { groups: unknown[] }) => p.groups.length);
    expect(new Set(counts).size).toBe(1);
  });

  it("the limit of the driver changes the result: 600 m is fine at 15 minutes, not at 7", async () => {
    const relaxed = await ask([A, B], places(A, B), 15);
    const strict = await ask([A, B], places(A, B), 7);
    const parkings = (json: { plans: { label: string; groups: unknown[] }[] }) =>
      json.plans.find((p) => p.label === "balanced")!.groups.length;
    expect(parkings(relaxed)).toBe(1);
    expect(parkings(strict)).toBe(2);
    expect(strict.meta.walkLimitMin).toBe(7);
  });

  it("the search radius follows the walking limit", () => {
    expect(candidateRadiusM(15)).toBe(1050);
    expect(candidateRadiusM(3)).toBe(600); // never below 600 m
    expect(candidateRadiusM(30)).toBe(1500); // never above 1500 m
  });

  it("explains a split when the stops are close but no single place fits them", () => {
    const labelled = [A, B].map((s) => ({ ...s }));
    expect(splitReason(labelled, 0, 1, 40, 15)).toMatchObject({
      code: "split_over_limit",
      params: { leg: 40, limit: 15 },
    });
    expect(splitReason(labelled, 0, 1, 10, 15)).toMatchObject({
      code: "split_no_common",
      params: { limit: 15 },
    });
    expect(splitReason(labelled, 0, 1, Infinity, 15).code).toBe("split_no_path");
  });
});
