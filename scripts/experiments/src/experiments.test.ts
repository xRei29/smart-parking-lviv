import {
  rankAllGroups,
  type Candidate,
  type PlanningInput,
  type SiteTariff,
} from "@smart-parking/domain";
import { describe, expect, it } from "vitest";
import { runB1, runB2, runB3, runB4, runB4c } from "./algorithms.js";
import { evaluateChoices } from "./evaluate.js";
import { createRng, randInt } from "./rng.js";
import { distanceFromCenterM, generateScenarios, offsetPoint, CENTER } from "./scenarios.js";
import { ci95, comparePaired, mean, median, percentile, stdDev } from "./stats.js";

describe("rng", () => {
  it("gives the same numbers for the same seed, different for another", () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
  });

  it("randInt includes both ends", () => {
    const rng = createRng(1);
    const seen = new Set(Array.from({ length: 500 }, () => randInt(rng, 1, 5)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("generateScenarios", () => {
  const scenarios = generateScenarios(300, 20261107);

  it("is reproducible", () => {
    expect(generateScenarios(300, 20261107)).toEqual(scenarios);
    expect(generateScenarios(300, 1)).not.toEqual(scenarios);
  });

  it("follows the rules of the plan: 1-5 stops, dwell 15-180 in steps of 5, inside the center", () => {
    expect(scenarios).toHaveLength(300);
    for (const s of scenarios) {
      expect(s.stops.length).toBeGreaterThanOrEqual(1);
      expect(s.stops.length).toBeLessThanOrEqual(5);
      for (const stop of s.stops) {
        expect(stop.dwellMin).toBeGreaterThanOrEqual(15);
        expect(stop.dwellMin).toBeLessThanOrEqual(180);
        expect(stop.dwellMin % 5).toBe(0);
        expect(distanceFromCenterM(stop)).toBeLessThanOrEqual(2001);
      }
    }
  });

  it("uses every number of stops and a spread of arrival hours and weekdays", () => {
    expect(new Set(scenarios.map((s) => s.stops.length))).toEqual(new Set([1, 2, 3, 4, 5]));
    const hours = scenarios.map((s) => Number(s.arrivalAt.slice(11, 13)));
    expect(Math.min(...hours)).toBeLessThanOrEqual(8);
    expect(Math.max(...hours)).toBeGreaterThanOrEqual(21);
    const days = new Set(scenarios.map((s) => s.arrivalAt.slice(0, 10)));
    expect(days.size).toBe(7);
    for (const s of scenarios) expect(Number.isNaN(Date.parse(s.arrivalAt))).toBe(false);
  });

  it("offsetPoint moves by about the requested distance", () => {
    const moved = offsetPoint(CENTER, 1000, Math.PI / 3);
    expect(distanceFromCenterM(moved)).toBeCloseTo(1000, -1);
  });
});

describe("stats", () => {
  it("mean, median, percentile and standard deviation", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(percentile([1, 2, 3, 4, 5], 95)).toBeCloseTo(4.8, 10);
    expect(percentile([7], 95)).toBe(7);
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
    expect(Number.isNaN(mean([]))).toBe(true);
  });

  it("ci95 shrinks as the sample grows", () => {
    const small = Array.from({ length: 10 }, (_, i) => i);
    const large = Array.from({ length: 1000 }, (_, i) => i % 10);
    expect(ci95(large)).toBeLessThan(ci95(small));
    expect(ci95([1])).toBe(0);
  });

  it("comparePaired counts wins, ties and losses", () => {
    const r = comparePaired([1, 5, 3, 3.001], [2, 4, 3, 3]);
    expect(r).toMatchObject({ n: 4, wins: 1, losses: 1, ties: 2 });
    expect(r.meanDifference).toBeCloseTo((-1 + 1 + 0 + 0.001) / 4, 10);
  });
});

// --- algorithms on a small hand-made case ---------------------------------------------------

const WED_10 = new Date("2026-06-10T07:00:00Z"); // 10:00 in Kyiv
const paid = (rate: number): SiteTariff => ({
  code: `R${rate}`,
  rateUahPerHour: rate,
  billingStepMin: 15,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
});
const quiet = {
  weekday: Array<number>(24).fill(0),
  saturday: Array<number>(24).fill(0),
  sunday_holiday: Array<number>(24).fill(0),
};
const place = (id: number, lat: number, lng: number, tariff: SiteTariff | null): Candidate => ({
  id,
  siteId: id,
  lat,
  lng,
  tariff,
  occupancy: quiet,
});

/** One stop at the center; candidate 0 right at it (dear), 1 about 300 m away (free), 2 far away. */
function oneStopInput(): PlanningInput {
  const p = CENTER;
  return {
    stops: [{ label: "A", lat: p.lat, lng: p.lng, dwellMin: 60 }],
    candidates: [
      place(1, p.lat, p.lng, paid(90)),
      place(2, p.lat + 0.0027, p.lng, null),
      place(3, p.lat + 0.02, p.lng, null),
    ],
    walkToStops: [[0.5], [4], [28]],
    walkBetweenStops: [[0]],
    valuePerMin: 1,
    maxWalkMin: 12,
  };
}

describe("baselines", () => {
  it("B1 takes the candidate nearest to the centroid, whatever it costs", () => {
    expect(runB1(oneStopInput()).choices).toEqual([{ group: [0], candidateIndex: 0 }]);
  });

  it("B2 takes the cheapest zone within 500 m of the centroid", () => {
    // candidate 0 (90 UAH/h) and 1 (free, ~300 m) are within 500 m: the free one is cheaper
    expect(runB2(oneStopInput()).choices).toEqual([{ group: [0], candidateIndex: 1 }]);
  });

  it("B2 falls back to the nearest candidate when nothing is within the radius", () => {
    const input = oneStopInput();
    expect(runB2(input, 0.0001).choices).toEqual([{ group: [0], candidateIndex: 0 }]);
  });

  it("B3 follows the cost function: a patient driver parks free and walks, a busy one pays", () => {
    const patient = { ...oneStopInput(), valuePerMin: 0.5 };
    const busy = { ...oneStopInput(), valuePerMin: 20 };
    expect(runB3(patient, WED_10).choices![0]!.candidateIndex).toBe(1);
    expect(runB3(busy, WED_10).choices![0]!.candidateIndex).toBe(0);
  });

  it("B3 finds nothing when every parking is beyond the walking limit", () => {
    const input = { ...oneStopInput(), walkToStops: [[20], [25], [30]] };
    expect(runB3(input, WED_10).choices).toBeNull();
  });

  it("empty candidate sets give no plan", () => {
    const input = { ...oneStopInput(), candidates: [], walkToStops: [] };
    expect(runB1(input).choices).toBeNull();
    expect(runB2(input).choices).toBeNull();
  });
});

describe("common evaluation", () => {
  const drive = () => 5;

  it("prices B1 and B3 with the same function and reports walking-limit violations", () => {
    const input = oneStopInput();
    const far = { ...input, walkToStops: [[0.5], [4], [28]] };
    const farChoice = [{ group: [0], candidateIndex: 2 }];
    const e = evaluateChoices(far, farChoice, WED_10, drive, 12);
    expect(e).toMatchObject({ feasible: true, k: 1, violatesMaxWalk: true, maxWalkToStopMin: 28 });
    // walk 28 + 28 minutes at v = 1, free parking, no queue: cost = 56
    expect(e.totalCost).toBeCloseTo(56, 6);

    const near = evaluateChoices(input, [{ group: [0], candidateIndex: 1 }], WED_10, drive, 12);
    expect(near.violatesMaxWalk).toBe(false);
    expect(near.feeUah).toBe(0);
  });

  it("an unreachable parking makes the plan infeasible", () => {
    const input = { ...oneStopInput(), walkToStops: [[Infinity], [4], [28]] };
    const e = evaluateChoices(input, [{ group: [0], candidateIndex: 0 }], WED_10, drive, 12);
    expect(e.feasible).toBe(false);
  });

  it("B4 is never worse than B3 on one stop (the single parking is one of its options)", () => {
    for (const v of [0.5, 1.5, 4]) {
      const input = { ...oneStopInput(), valuePerMin: v };
      const values = [0.5, 1.5, 4].includes(v) ? [0.5, 1.5, 4] : [0.5, 1.5, 4, v];
      const rankings = values.map((value) =>
        rankAllGroups({ ...input, valuePerMin: value }, WED_10),
      );
      const b4 = runB4(input, WED_10, values, rankings, drive).choices!;
      const b3 = runB3(input, WED_10).choices!;
      const cost = (c: typeof b3) => evaluateChoices(input, c, WED_10, drive, 12).totalCost;
      expect(cost(b4)).toBeLessThanOrEqual(cost(b3) + 1e-9);
    }
  });
});

describe("one parking first against the cost-only reference", () => {
  /** Two stops 8 minutes apart; two parkings (1 + 1 walk each, drive 2, repark 8) are cheaper. */
  const twoStops = (): PlanningInput => ({
    stops: [
      { label: "A", lat: CENTER.lat, lng: CENTER.lng, dwellMin: 30 },
      { label: "B", lat: CENTER.lat, lng: CENTER.lng, dwellMin: 30 },
    ],
    candidates: [
      place(1, CENTER.lat, CENTER.lng, null),
      place(2, CENTER.lat, CENTER.lng, null),
      place(3, CENTER.lat, CENTER.lng, null),
    ],
    walkToStops: [
      [1, 8],
      [8, 1],
      [4, 4],
    ],
    walkBetweenStops: [
      [0, 8],
      [8, 0],
    ],
    valuePerMin: 1.5,
    maxWalkMin: 15,
  });
  const drive = () => 2;
  const values = [0.5, 1.5, 4];
  const rankings = (input: PlanningInput) =>
    values.map((v) => rankAllGroups({ ...input, valuePerMin: v }, WED_10));

  it("B4 keeps one parking, the reference B4c takes two because it is cheaper", () => {
    const input = twoStops();
    const b4 = runB4(input, WED_10, values, rankings(input), drive).choices!;
    const b4c = runB4c(input, WED_10, values, rankings(input), drive).choices!;
    expect(b4).toHaveLength(1);
    expect(b4c).toHaveLength(2);
    const cost = (c: typeof b4) => evaluateChoices(input, c, WED_10, drive, 15).totalCost;
    expect(cost(b4c)).toBeLessThan(cost(b4)); // the price of convenience is positive here
  });

  it("the walking limit counts the walk between the stops when plans are judged", () => {
    const input = {
      ...twoStops(),
      walkBetweenStops: [
        [0, 20],
        [20, 0],
      ],
    };
    // one parking for both stops is impossible: B4 splits as well
    expect(runB4(input, WED_10, values, rankings(input), drive).choices).toHaveLength(2);
    // a baseline that puts both in one parking is priced, and reported as a violation
    const oneParking = [{ group: [0, 1], candidateIndex: 2 }];
    const e = evaluateChoices(input, oneParking, WED_10, drive, 15);
    expect(e).toMatchObject({ feasible: true, maxLegMin: 20, violatesMaxWalk: true });
  });
});
