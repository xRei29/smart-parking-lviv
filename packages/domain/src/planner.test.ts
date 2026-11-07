import { describe, expect, it } from "vitest";
import type { Candidate, PlanningInput, SiteTariff } from "./optimizer.js";
import {
  assemblePlan,
  choosePlans,
  collectCandidateIndices,
  evaluatePlan,
  rankAllGroups,
  VALUE_PRESETS,
  type DriveFn,
} from "./planner.js";

// Wednesday 2026-06-10 10:00 in Kyiv (UTC+3).
const WED_10 = new Date("2026-06-10T07:00:00Z");

const paid: SiteTariff = {
  code: "T40",
  rateUahPerHour: 40,
  billingStepMin: 30,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
};

const freeOcc = {
  weekday: Array(24).fill(0),
  saturday: Array(24).fill(0),
  sunday_holiday: Array(24).fill(0),
};

function candidate(id: number, tariff: SiteTariff | null): Candidate {
  return { id, siteId: id, lat: 0, lng: 0, tariff, occupancy: freeOcc };
}

const stop = (label: string, dwellMin: number) => ({ label, lat: 0, lng: 0, dwellMin });

/** Drive time is the same for every pair of different candidates. */
const constantDrive =
  (minutes: number): DriveFn =>
  (a, b) =>
    a === b ? 0 : minutes;

function run(input: PlanningInput, drive: DriveFn, values: readonly number[]) {
  const rankings = values.map((v) => rankAllGroups({ ...input, valuePerMin: v }, WED_10));
  return choosePlans(input, values, rankings, WED_10, drive);
}

describe("two distant stops", () => {
  // Stop 0 and stop 1 are far apart; A is next to stop 0, B next to stop 1.
  const input: PlanningInput = {
    stops: [stop("A", 30), stop("B", 30)],
    candidates: [candidate(1, null), candidate(2, null)],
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

  it("one parking is impossible, so the plan has two groups", () => {
    const { plan } = run(input, constantDrive(5), [1])[0]!;
    expect(plan.groups.map((g) => g.group)).toEqual([[0], [1]]);
    expect(plan.groups.map((g) => g.candidateIndex)).toEqual([0, 1]);
    // Each group: walk 1+1 = 2 min, free, no search -> cost 2. Plus v * (drive 5 + repark 8) = 13.
    expect(plan.totalCostUah).toBeCloseTo(2 + 2 + 13, 10);
    expect(plan.driveMinTotal).toBe(5);
    expect(plan.walkMinTotal).toBe(4);
  });

  it("the second group starts after the first one ended, drive and repark", () => {
    const rankings = rankAllGroups(input, WED_10);
    const drive = constantDrive(5);
    const choices = assemblePlan(input, rankings, drive)!;
    const plan = evaluatePlan(input, choices, WED_10, drive)!;
    // First stay: 1.1*30 + 2 = 35 min; then 5 drive + 8 repark.
    const gap = plan.groups[1]!.startsAt.getTime() - plan.groups[0]!.startsAt.getTime();
    expect(gap / 60_000).toBeCloseTo(35 + 5 + 8, 10);
  });

  it("returns no plan when the car cannot be driven between the parkings", () => {
    expect(run(input, () => Infinity, [1])).toEqual([]);
  });
});

describe("close stops", () => {
  it("prefers one parking when moving the car costs more than walking", () => {
    const input: PlanningInput = {
      stops: [stop("A", 30), stop("B", 30)],
      candidates: [candidate(1, null), candidate(2, null), candidate(3, null)],
      // Candidate 3 is a bit further from both stops but serves both.
      walkToStops: [
        [1, 10],
        [10, 1],
        [4, 4],
      ],
      walkBetweenStops: [
        [0, 3],
        [3, 0],
      ],
      valuePerMin: 1.5,
      maxWalkMin: 12,
    };
    const { plan } = run(input, constantDrive(5), [1.5])[0]!;
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]!.group).toEqual([0, 1]);
    expect(plan.groups[0]!.candidateIndex).toBe(2);
  });
});

describe("labels and presets", () => {
  // Free place 10 min away vs a paid one 1 min away (60 UAH for 68 min -> billed 90 min).
  const input = (valuePerMin: number): PlanningInput => ({
    stops: [stop("A", 60)],
    candidates: [candidate(1, null), candidate(2, paid)],
    walkToStops: [[10], [1]],
    walkBetweenStops: [[0]],
    valuePerMin,
    maxWalkMin: 15,
  });
  const values = (user: number) => [...new Set([...VALUE_PRESETS, user])].sort((a, b) => a - b);

  it("a patient user gets the free place as balanced and the near paid one as closest", () => {
    const labeled = run(input(1.5), constantDrive(5), values(1.5));
    expect(labeled.map((l) => [l.label, l.plan.groups[0]!.candidateIndex])).toEqual([
      ["balanced", 0],
      ["closest", 1],
    ]);
  });

  it("a busy user gets the near paid place as balanced and the free one as economy", () => {
    const labeled = run(input(4), constantDrive(5), values(4));
    expect(labeled.map((l) => [l.label, l.plan.groups[0]!.candidateIndex])).toEqual([
      ["economy", 0],
      ["balanced", 1],
    ]);
    // All plans are priced with the user's value of time: balanced is the cheapest of them.
    expect(labeled[1]!.plan.totalCostUah).toBeLessThan(labeled[0]!.plan.totalCostUah);
  });

  it("gives a single balanced plan when all presets agree", () => {
    const one: PlanningInput = {
      ...input(1.5),
      candidates: [candidate(1, null)],
      walkToStops: [[3]],
    };
    const labeled = run(one, constantDrive(5), values(1.5));
    expect(labeled.map((l) => l.label)).toEqual(["balanced"]);
  });
});

describe("helpers", () => {
  it("collects each ranked candidate once", () => {
    const input: PlanningInput = {
      stops: [stop("A", 30)],
      candidates: [candidate(1, null), candidate(2, null)],
      walkToStops: [[1], [2]],
      walkBetweenStops: [[0]],
      valuePerMin: 1,
      maxWalkMin: 12,
    };
    const ranking = rankAllGroups(input, WED_10);
    expect(collectCandidateIndices([ranking, ranking])).toEqual([0, 1]);
  });
});
