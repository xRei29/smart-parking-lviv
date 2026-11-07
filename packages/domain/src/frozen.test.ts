// FROZEN FUNCTIONS (PLAN section 13, phase 9).
//
// The experiments in docs/experiments were run with exactly these cost functions. If a test in
// this file fails, you changed the numbers of the optimizer (or of the tariff engine under it):
// the published results no longer describe the code. Either undo the change, or consciously
// re-run `pnpm experiments:run`, update docs/experiments and docs/FROZEN.md, and only then
// update the expected values below.
import { describe, expect, it } from "vitest";
import { haversineM } from "./distance.js";
import {
  DEFAULT_OPTIMIZER_CONFIG,
  evaluateGroup,
  feeWithHolidays,
  memoizedFee,
  type Candidate,
  type PlanningInput,
  type SiteTariff,
} from "./optimizer.js";
import {
  VALUE_PRESETS,
  assemblePlan,
  choosePlans,
  collectCandidateIndices,
  evaluatePlan,
  rankAllGroups,
  type DriveFn,
} from "./planner.js";

const WED_10 = new Date("2026-06-10T07:00:00Z"); // Wednesday 10:00 in Kyiv

describe("frozen constants", () => {
  it("the optimizer parameters of PLAN section 7", () => {
    expect(DEFAULT_OPTIMIZER_CONFIG).toEqual({
      searchMaxMin: 15,
      stayFactor: 1.1,
      unknownOccupancy: 0.5,
      searchExponent: 4,
      reparkMin: 8,
      transferEstimateMin: 10,
      preferFewerParkings: true,
    });
    expect([...VALUE_PRESETS]).toEqual([0.5, 1.5, 4]);
  });
});

const tariff = (code: string, rate: number): SiteTariff => ({
  code,
  rateUahPerHour: rate,
  billingStepMin: 15,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
});
const flat = (value: number) => ({
  weekday: Array<number>(24).fill(value),
  saturday: Array<number>(24).fill(value),
  sunday_holiday: Array<number>(24).fill(value),
});
const place = (id: number, tariffOrNull: SiteTariff | null, occ: number | null): Candidate => ({
  id,
  siteId: id,
  lat: 0,
  lng: 0,
  tariff: tariffOrNull,
  occupancy: occ === null ? null : flat(occ),
});

describe("frozen cost function (hand-computed)", () => {
  it("Cost = Fee + v * (Walk + Search), T_stay = 1.1 * dwell + Walk", () => {
    // walk 1 + 1; stay = 1.1 * 60 + 2 = 68 min, billed in 15-minute steps = 75 min = 50 UAH at 40/h
    // occupancy 0.5 -> search = 15 * 0.5^4 = 0.9375 min; v = 2
    // cost = 50 + 2 * (2 + 0.9375) = 55.875
    const input: PlanningInput = {
      stops: [{ label: "A", lat: 0, lng: 0, dwellMin: 60 }],
      candidates: [place(1, tariff("T", 40), 0.5)],
      walkToStops: [[1]],
      walkBetweenStops: [[0]],
      valuePerMin: 2,
      maxWalkMin: 15,
    };
    const result = evaluateGroup(input, 0, [0], WED_10);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.stayMin).toBeCloseTo(68, 10);
    expect(result.evaluation.feeUah).toBe(50);
    expect(result.evaluation.searchMin).toBeCloseTo(0.9375, 10);
    expect(result.evaluation.costUah).toBeCloseTo(55.875, 10);
  });

  it("a plan with two parkings: the drive and the repark time are priced at v", () => {
    const input: PlanningInput = {
      stops: [
        { label: "A", lat: 0, lng: 0, dwellMin: 30 },
        { label: "B", lat: 0, lng: 0, dwellMin: 30 },
      ],
      candidates: [place(1, null, 0), place(2, null, 0)],
      walkToStops: [
        [1, 25],
        [25, 1],
      ],
      walkBetweenStops: [
        [0, 24],
        [24, 0],
      ],
      valuePerMin: 1,
      maxWalkMin: 12,
    };
    const drive: DriveFn = (a, b) => (a === b ? 0 : 5);
    const choices = assemblePlan(input, rankAllGroups(input, WED_10), drive)!;
    const plan = evaluatePlan(input, choices, WED_10, drive)!;
    // each group costs 2 (walk 1 + 1); drive 5 + repark 8 = 13 -> 2 + 2 + 13
    expect(plan.groups).toHaveLength(2);
    expect(plan.totalCostUah).toBeCloseTo(17, 10);
  });
});

describe("frozen rule: one parking first", () => {
  // Two stops 8 minutes apart. Two parkings (1 + 1 walk each, drive 2, repark 8) are cheaper than
  // one in the middle (4 + 8 + 4 = 16 walk), but the one parking is within the walking limit, so
  // it must win. If the stops were more than the limit apart, two parkings are the only way.
  const stops2 = [
    { label: "A", lat: 0, lng: 0, dwellMin: 30 },
    { label: "B", lat: 0, lng: 0, dwellMin: 30 },
  ];
  const build = (between: number): PlanningInput => ({
    stops: stops2,
    candidates: [place(1, null, 0), place(2, null, 0), place(3, null, 0)],
    walkToStops: [
      [1, between],
      [between, 1],
      [4, 4],
    ],
    walkBetweenStops: [
      [0, between],
      [between, 0],
    ],
    valuePerMin: 1.5,
    maxWalkMin: 15,
  });
  const drive: DriveFn = (a, b) => (a === b ? 0 : 2);

  it("the limit decides how many parkings there are, not the cost", () => {
    const near = build(8);
    const nearPlan = assemblePlan(near, rankAllGroups(near, WED_10), drive)!;
    expect(nearPlan).toHaveLength(1);

    const far = build(16);
    const farPlan = assemblePlan(far, rankAllGroups(far, WED_10), drive)!;
    expect(farPlan).toHaveLength(2);
  });

  it("the walking limit is checked for every leg, the one between the stops too", () => {
    const input = build(16);
    const result = evaluateGroup(input, 2, [0, 1], WED_10);
    expect(result).toEqual({ ok: false, reason: "tooFar" });
  });
});

// --- a fingerprint of the whole optimizer on 40 synthetic scenarios ---------------------------

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CENTER = { lat: 49.8419, lng: 24.0315 };
const M_LAT = 111_320;
const M_LNG = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);

/** A 14 x 14 grid of candidates over about 2.4 km, with zone tariffs by distance from the center. */
function syntheticCandidates(): Candidate[] {
  const candidates: Candidate[] = [];
  const rng = mulberry32(77);
  for (let row = 0; row < 14; row++) {
    for (let col = 0; col < 14; col++) {
      const dy = (row - 6.5) * 180;
      const dx = (col - 6.5) * 180;
      const lat = CENTER.lat + dy / M_LAT;
      const lng = CENTER.lng + dx / M_LNG;
      const distance = Math.hypot(dx, dy);
      const zone =
        distance < 450
          ? tariff("I", 45)
          : distance < 900
            ? tariff("II", 35)
            : distance < 1300
              ? tariff("III", 30)
              : null;
      candidates.push({
        id: row * 14 + col + 1,
        siteId: row * 14 + col + 1,
        lat,
        lng,
        tariff: zone,
        occupancy: flat(
          Math.max(0.05, Math.min(0.95, 0.85 - distance / 2500 + (rng() - 0.5) * 0.2)),
        ),
      });
    }
  }
  return candidates;
}

/** Straight line x 1.3 at 80 m/min on foot and 500 m/min by car: the Haversine defaults. */
const walkMin = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  (haversineM(a, b) * 1.3) / 80;
const driveMin = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  (haversineM(a, b) * 1.3) / 500;

describe("frozen optimizer fingerprint", () => {
  it("40 synthetic scenarios give exactly the recorded totals", () => {
    const candidates = syntheticCandidates();
    const rng = mulberry32(20261107);
    const fee = memoizedFee(feeWithHolidays()).fee;

    let totalCost = 0;
    let totalFee = 0;
    let totalWalk = 0;
    let multiParking = 0;
    let labels = 0;

    for (let s = 0; s < 40; s++) {
      const n = 1 + Math.floor(rng() * 5);
      const stops = Array.from({ length: n }, () => ({
        label: "x",
        lat: CENTER.lat + ((rng() - 0.5) * 2200) / M_LAT,
        lng: CENTER.lng + ((rng() - 0.5) * 2200) / M_LNG,
        dwellMin: 15 + Math.floor(rng() * 34) * 5,
      }));
      const hour = 7 + Math.floor(rng() * 15);
      const arrival = new Date(Date.UTC(2026, 10, 9 + Math.floor(rng() * 7), hour - 2, 0));
      const input: PlanningInput = {
        stops,
        candidates,
        walkToStops: candidates.map((c) => stops.map((st) => walkMin(c, st))),
        walkBetweenStops: stops.map((a) => stops.map((b) => walkMin(a, b))),
        valuePerMin: 1.5,
        maxWalkMin: 12,
      };
      const values = [...VALUE_PRESETS];
      const rankings = values.map((v) =>
        rankAllGroups({ ...input, valuePerMin: v }, arrival, 5, fee),
      );
      const used = collectCandidateIndices(rankings);
      const position = new Map(used.map((index, i) => [index, i]));
      const matrix = used.map((a) => used.map((b) => driveMin(candidates[a]!, candidates[b]!)));
      const drive: DriveFn = (a, b) => matrix[position.get(a)!]![position.get(b)!]!;

      const plans = choosePlans(input, values, rankings, arrival, drive, fee);
      labels += plans.length;
      const balanced = plans.find((p) => p.label === "balanced");
      if (!balanced) continue;
      totalCost += balanced.plan.totalCostUah;
      totalFee += balanced.plan.feeUah;
      totalWalk += balanced.plan.walkMinTotal;
      if (balanced.plan.groups.length > 1) multiParking++;
    }

    expect({
      totalCost: Number(totalCost.toFixed(4)),
      totalFee: Number(totalFee.toFixed(4)),
      totalWalk: Number(totalWalk.toFixed(4)),
      multiParking,
      labels,
    }).toEqual(FROZEN_FINGERPRINT);
  });
});

/**
 * Recorded with the optimizer as used in docs/experiments. Do not edit to make the test pass
 * without re-running the experiments (see the note at the top of this file).
 */
const FROZEN_FINGERPRINT = {
  totalCost: 4506.0176,
  totalFee: 1663.75,
  totalWalk: 1055.0299,
  multiParking: 32,
  labels: 59,
};
