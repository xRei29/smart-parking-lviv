import { describe, expect, it } from "vitest";
import {
  evaluateGroup,
  memoizedFee,
  planSingleParking,
  searchTimeMin,
  DEFAULT_OPTIMIZER_CONFIG,
  type Candidate,
  type PlanningInput,
  type SiteTariff,
} from "./optimizer.js";

// Wednesday 2026-06-10 10:00 in Kyiv (UTC+3).
const WED_10 = new Date("2026-06-10T07:00:00Z");

const paid: SiteTariff = {
  code: "T40",
  rateUahPerHour: 40,
  billingStepMin: 30,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
};

const flat = (value: number) => ({
  weekday: Array<number>(24).fill(value),
  saturday: Array<number>(24).fill(value),
  sunday_holiday: Array<number>(24).fill(value),
});

function candidate(
  id: number,
  tariff: SiteTariff | null,
  occ: number | null,
  siteId = id,
): Candidate {
  return { id, siteId, lat: 0, lng: 0, tariff, occupancy: occ === null ? null : flat(occ) };
}

/** One stop (60 min), walk[i] = walking minutes from candidate i to the stop. */
function oneStop(
  candidates: Candidate[],
  walk: number[],
  extra: Partial<PlanningInput> = {},
): PlanningInput {
  return {
    stops: [{ label: "A", lat: 0, lng: 0, dwellMin: 60 }],
    candidates,
    walkToStops: walk.map((w) => [w]),
    walkBetweenStops: [[0]],
    valuePerMin: 1,
    maxWalkMin: 15,
    ...extra,
  };
}

describe("searchTimeMin", () => {
  it("is S_max * occ^4 and clamps occupancy", () => {
    const c = DEFAULT_OPTIMIZER_CONFIG;
    expect(searchTimeMin(0, c)).toBe(0);
    expect(searchTimeMin(1, c)).toBe(15);
    expect(searchTimeMin(0.5, c)).toBeCloseTo(15 / 16, 10);
    expect(searchTimeMin(3, c)).toBe(15);
    expect(searchTimeMin(-1, c)).toBe(0);
  });
});

describe("evaluateGroup", () => {
  it("computes the cost by hand: fee + v * (walk + search)", () => {
    // walk 1+1 = 2; stay = 1.1*60 + 2 = 68 min -> rounded up to 90 -> 40/60*90 = 60 UAH.
    // occupancy 0.5 -> search 15/16 min. v = 2 -> cost = 60 + 2 * (2 + 0.9375) = 65.875.
    const input = oneStop([candidate(1, paid, 0.5)], [1], { valuePerMin: 2 });
    const result = evaluateGroup(input, 0, [0], WED_10);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.walkMin).toBe(2);
    expect(result.evaluation.stayMin).toBeCloseTo(68, 10);
    expect(result.evaluation.feeUah).toBe(60);
    expect(result.evaluation.costUah).toBeCloseTo(65.875, 10);
  });

  it("free parking has no fee; unknown occupancy is 0.5", () => {
    const input = oneStop([candidate(1, null, null)], [3]);
    const result = evaluateGroup(input, 0, [0], WED_10);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.feeUah).toBe(0);
    expect(result.evaluation.occupancy).toBe(0.5);
    expect(result.evaluation.costUah).toBeCloseTo(6 + 15 / 16, 10);
  });

  it("walks through several stops: parking -> s1 -> s2 -> parking", () => {
    const input: PlanningInput = {
      stops: [
        { label: "A", lat: 0, lng: 0, dwellMin: 30 },
        { label: "B", lat: 0, lng: 0, dwellMin: 30 },
      ],
      candidates: [candidate(1, null, 0)],
      walkToStops: [[2, 4]],
      walkBetweenStops: [
        [0, 3],
        [3, 0],
      ],
      valuePerMin: 1,
      maxWalkMin: 15,
    };
    const result = evaluateGroup(input, 0, [0, 1], WED_10);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.walkMin).toBe(2 + 3 + 4);
    expect(result.evaluation.maxWalkToStopMin).toBe(4);
    expect(result.evaluation.stayMin).toBeCloseTo(1.1 * 60 + 9, 10);
  });

  it("rejects: too far, unreachable, and longer than the maximum stay", () => {
    const far = oneStop([candidate(1, null, 0)], [16]);
    expect(evaluateGroup(far, 0, [0], WED_10)).toEqual({ ok: false, reason: "tooFar" });

    const unreachable = oneStop([candidate(1, null, 0)], [Infinity]);
    expect(evaluateGroup(unreachable, 0, [0], WED_10)).toEqual({
      ok: false,
      reason: "unreachable",
    });

    const limited = { ...paid, maxStayMin: 60 };
    const tooLong = oneStop([candidate(1, limited, 0)], [1]); // stay 68 > 60
    expect(evaluateGroup(tooLong, 0, [0], WED_10)).toEqual({ ok: false, reason: "tooLong" });
  });

  it("fee is zero outside paid hours (night)", () => {
    const night = new Date("2026-06-10T21:00:00Z"); // 00:00 Kyiv
    const input = oneStop([candidate(1, paid, 0)], [1]);
    const result = evaluateGroup(input, 0, [0], night);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.feeUah).toBe(0);
  });
});

describe("planSingleParking", () => {
  const cheapFar = candidate(1, null, 0); // free, 10 min away
  const dearNear = candidate(2, paid, 0); // 60 UAH, 1 min away

  it("a patient driver (v = 1) takes the free far place, a busy one (v = 4) the near paid one", () => {
    // cheapFar: walk 20 -> cost 20 * v.  dearNear: 60 + 2 * v.
    const calm = planSingleParking(
      oneStop([cheapFar, dearNear], [10, 1], { valuePerMin: 1 }),
      WED_10,
    );
    expect(calm.ranked.map((e) => e.candidateIndex)).toEqual([0, 1]);
    const busy = planSingleParking(
      oneStop([cheapFar, dearNear], [10, 1], { valuePerMin: 4 }),
      WED_10,
    );
    expect(busy.ranked.map((e) => e.candidateIndex)).toEqual([1, 0]);
  });

  it("keeps only the best candidate of each site", () => {
    const a = candidate(1, null, 0, 7);
    const b = candidate(2, null, 0, 7);
    const result = planSingleParking(oneStop([a, b], [5, 2]), WED_10);
    expect(result.ranked).toHaveLength(1);
    expect(result.ranked[0]!.candidateIndex).toBe(1);
  });

  it("limits the result to topK and counts rejections", () => {
    const many = Array.from({ length: 8 }, (_, i) => candidate(i + 1, null, 0));
    const walk = [1, 2, 3, 4, 5, 6, 7, 99];
    const result = planSingleParking(oneStop(many, walk), WED_10, 5);
    expect(result.ranked).toHaveLength(5);
    expect(result.rejected).toEqual({ unreachable: 0, tooFar: 1, tooLong: 0 });
    expect(result.evaluated).toBe(8);
  });

  it("returns nothing when no candidate is allowed", () => {
    const result = planSingleParking(oneStop([candidate(1, null, 0)], [Infinity]), WED_10);
    expect(result.ranked).toEqual([]);
  });

  it("breaks ties deterministically by walk, then id", () => {
    const x = candidate(5, null, 0);
    const y = candidate(3, null, 0);
    const result = planSingleParking(oneStop([x, y], [4, 4]), WED_10);
    expect(result.ranked.map((e) => e.candidateIndex)).toEqual([1, 0]);
  });
});

describe("memoizedFee", () => {
  it("asks the real calculation once for equal questions", () => {
    let real = 0;
    const m = memoizedFee(() => {
      real++;
      return 12;
    });
    m.fee(paid, WED_10, 68);
    m.fee(paid, WED_10, 68);
    m.fee(paid, WED_10, 69);
    expect(real).toBe(2);
    expect(m.hits()).toBe(1);
    expect(m.calls()).toBe(3);
  });
});

describe("walking between the stops of a group", () => {
  const twoStops = (between: number): PlanningInput => ({
    stops: [
      { label: "A", lat: 0, lng: 0, dwellMin: 30 },
      { label: "B", lat: 0, lng: 0, dwellMin: 30 },
    ],
    candidates: [candidate(1, null, 0)],
    walkToStops: [[4, 5]],
    walkBetweenStops: [
      [0, between],
      [between, 0],
    ],
    valuePerMin: 1,
    maxWalkMin: 15,
  });

  it("accepts a group whose neighbouring stops are within the limit and reports the longest leg", () => {
    const result = evaluateGroup(twoStops(10), 0, [0, 1], WED_10);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.maxLegMin).toBe(10);
    expect(result.evaluation.maxWalkToStopMin).toBe(5);
    expect(result.evaluation.walkMin).toBe(4 + 10 + 5);
  });

  it("rejects a group whose stops are farther apart than the limit, whatever the parking", () => {
    expect(evaluateGroup(twoStops(16), 0, [0, 1], WED_10)).toEqual({ ok: false, reason: "tooFar" });
    expect(evaluateGroup(twoStops(15), 0, [0, 1], WED_10).ok).toBe(true); // the limit itself is allowed
  });

  it("a single stop has no legs", () => {
    const input = oneStop([candidate(1, null, 0)], [3]);
    const result = evaluateGroup(input, 0, [0], WED_10);
    if (!result.ok) throw new Error("rejected");
    expect(result.evaluation.maxLegMin).toBe(0);
  });

  it("an unreachable leg makes the group impossible", () => {
    expect(evaluateGroup(twoStops(Infinity), 0, [0, 1], WED_10)).toEqual({
      ok: false,
      reason: "unreachable",
    });
  });
});
