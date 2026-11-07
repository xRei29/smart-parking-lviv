import { describe, expect, it } from "vitest";
import {
  MAIN_V,
  SENSITIVITY_VALUES,
  buildCharts,
  convenience,
  multiParkingScenarios,
  buildReport,
  byNumberOfStops,
  commonScenarios,
  pairedAgainstB4,
  resultsCsv,
  sensitivity,
  summarize,
  type ResultRow,
} from "./analysis.js";
import type { AlgoId } from "./algorithms.js";

function row(over: Partial<ResultRow> & Pick<ResultRow, "scenario" | "algo">): ResultRow {
  return {
    v: MAIN_V,
    nStops: 2,
    nCandidates: 100,
    arrivalHour: 10,
    weekday: 1,
    feasible: true,
    k: 1,
    totalCost: 100,
    feeUah: 20,
    walkMin: 10,
    driveMin: 0,
    maxWalkToStopMin: 5,
    maxLegMin: 3,
    violatesMaxWalk: false,
    computeMs: 1,
    ...over,
  };
}

const ALGOS: AlgoId[] = ["B1", "B2", "B3", "B4", "B4c"];

/** Three scenarios, every algorithm; costs make B4 the cheapest in two of three. */
function sample(): ResultRow[] {
  const costs: Record<AlgoId, number[]> = {
    B1: [150, 160, 170],
    B2: [140, 150, 160],
    B3: [100, 110, 120],
    B4: [100, 90, 125],
    // the cost-only reference is never dearer than B4; in scenario 2 it uses two parkings
    B4c: [100, 80, 120],
  };
  return ALGOS.flatMap((algo) =>
    [1, 2, 3].map((scenario) =>
      row({
        scenario,
        algo,
        totalCost: costs[algo][scenario - 1]!,
        k: (algo === "B4" || algo === "B4c") && scenario === 2 ? 2 : 1,
        violatesMaxWalk: algo === "B1" && scenario === 1,
        nStops: scenario,
      }),
    ),
  );
}

describe("commonScenarios", () => {
  it("keeps only scenarios solved by every algorithm", () => {
    const rows = sample();
    rows.find((r) => r.algo === "B3" && r.scenario === 2)!.feasible = false;
    expect([...commonScenarios(rows, MAIN_V)].sort()).toEqual([1, 3]);
  });
});

describe("summarize", () => {
  it("averages over the common scenarios and counts shares", () => {
    const [b1, , b3, b4] = summarize(sample());
    expect(b1).toMatchObject({ algo: "B1", scenarios: 3, feasible: 3, commonScenarios: 3 });
    expect(b1!.meanCost).toBeCloseTo(160, 10);
    expect(b1!.shareViolatesMaxWalk).toBeCloseTo(1 / 3, 10);
    expect(b3!.medianCost).toBe(110);
    expect(b4!.meanCost).toBeCloseTo((100 + 90 + 125) / 3, 10);
    expect(b4!.shareMultiPark).toBeCloseTo(1 / 3, 10);
    expect(b4!.computeP95Ms).toBe(1);
  });

  it("an unsolved scenario is left out of every algorithm's average", () => {
    const rows = sample();
    rows.find((r) => r.algo === "B3" && r.scenario === 3)!.feasible = false;
    const summary = summarize(rows);
    expect(summary.every((s) => s.commonScenarios === 2)).toBe(true);
    expect(summary[0]!.meanCost).toBeCloseTo(155, 10); // B1: (150 + 160) / 2
    expect(summary[2]!.feasible).toBe(2);
  });
});

describe("pairedAgainstB4", () => {
  it("counts wins, ties and losses against each baseline", () => {
    const [vsB1, , vsB3] = pairedAgainstB4(sample());
    expect(vsB1).toMatchObject({ baseline: "B1", n: 3, b4Wins: 3, ties: 0, b4Losses: 0 });
    expect(vsB3).toMatchObject({ baseline: "B3", n: 3, b4Wins: 1, ties: 1, b4Losses: 1 });
    // B4 - B3 = (0 - 20 + 5) / 3 = -5; the baseline mean is 110
    expect(vsB3!.meanDifference).toBeCloseTo(-5, 10);
    expect(vsB3!.savingPercent).toBeCloseTo((5 / 110) * 100, 10);
  });
});

describe("scenarios that need several parkings", () => {
  it("are those that B4 solves and B3 does not", () => {
    const rows = sample();
    expect([...multiParkingScenarios(rows)]).toEqual([]);
    rows.find((r) => r.algo === "B3" && r.scenario === 2)!.feasible = false;
    expect([...multiParkingScenarios(rows)]).toEqual([2]);
  });

  it("the summary can describe just them", () => {
    const rows = sample();
    rows.find((r) => r.algo === "B3" && r.scenario === 2)!.feasible = false;
    const multi = summarize(rows, MAIN_V, multiParkingScenarios(rows));
    const b4 = multi.find((s) => s.algo === "B4")!;
    expect(b4).toMatchObject({ commonScenarios: 1, meanCost: 90, meanParkings: 2 });
    expect(multi.find((s) => s.algo === "B3")!.commonScenarios).toBe(0);
  });
});

describe("the price of convenience", () => {
  it("is B4 minus the cost-only reference on the same scenarios", () => {
    const price = convenience(sample());
    // B4 - B4c = (100-100, 90-80, 125-120) = (0, 10, 5): on average 5
    expect(price.n).toBe(3);
    expect(price.extraCostUah).toBeCloseTo(5, 10);
    expect(price.extraCostPercent).toBeCloseTo((5 / ((100 + 80 + 120) / 3)) * 100, 10);
    expect(price.shareDifferentCount).toBe(0); // both split scenario 2
    expect(price.parkingsB4).toBeCloseTo(4 / 3, 10);
  });

  it("counts scenarios where the rule changed the number of parkings", () => {
    const rows = sample();
    // the reference splits scenario 3 into two parkings while B4 keeps one
    const ref = rows.find((r) => r.algo === "B4c" && r.scenario === 3)!;
    ref.k = 2;
    const price = convenience(rows);
    expect(price.shareDifferentCount).toBeCloseTo(1 / 3, 10);
    expect(price.shareOneParkingB4).toBeCloseTo(2 / 3, 10);
    expect(price.shareOneParkingB4c).toBeCloseTo(1 / 3, 10);
  });
});

describe("valid-only comparison", () => {
  it("leaves out scenarios where the baseline broke the walking limit", () => {
    // In the sample B1 violates the limit in scenario 1 only
    const all = pairedAgainstB4(sample());
    const valid = pairedAgainstB4(sample(), MAIN_V, true);
    expect(all[0]!.n).toBe(3);
    expect(valid[0]).toMatchObject({ baseline: "B1", n: 2 });
    expect(valid[1]!.n).toBe(3); // B2 never violates
    // B4 - B1 on scenarios 2 and 3: (90 - 160 + 125 - 170) / 2 = -57.5
    expect(valid[0]!.meanDifference).toBeCloseTo(-57.5, 10);
  });

  it("the summary reports the cost of valid plans only", () => {
    const [b1, , , b4] = summarize(sample());
    expect(b1).toMatchObject({ validPlans: 2 });
    expect(b1!.meanCostValid).toBeCloseTo(165, 10); // (160 + 170) / 2
    expect(b4!.validPlans).toBe(3);
  });
});

describe("sensitivity and by-stops tables", () => {
  const rows = SENSITIVITY_VALUES.flatMap((v) =>
    sample().map((r) => ({ ...r, v, totalCost: r.totalCost * v })),
  );

  it("has a row per value of v and algorithm", () => {
    const table = sensitivity(rows);
    expect(table).toHaveLength(SENSITIVITY_VALUES.length * 5);
    const b3At4 = table.find((r) => r.v === 4 && r.algo === "B3")!;
    expect(b3At4.meanCost).toBeCloseTo(110 * 4, 10);
  });

  it("splits the scenarios by the number of stops", () => {
    const table = byNumberOfStops(rows);
    expect(table).toHaveLength(5 * 5);
    expect(table.find((r) => r.nStops === 2 && r.algo === "B4")!.shareMultiPark).toBe(1);
    expect(Number.isNaN(table.find((r) => r.nStops === 5 && r.algo === "B1")!.meanCost)).toBe(true);
  });
});

describe("files", () => {
  const rows = SENSITIVITY_VALUES.flatMap((v) => sample().map((r) => ({ ...r, v })));
  const summary = summarize(rows);
  const paired = pairedAgainstB4(rows);
  const sens = sensitivity(rows);
  const byStops = byNumberOfStops(rows);

  it("the results CSV has a header and one line per row", () => {
    const lines = resultsCsv(rows).trim().split("\n");
    expect(lines).toHaveLength(rows.length + 1);
    expect(lines[0]).toContain("scenario,algo,v");
  });

  it("builds every chart as an SVG", () => {
    const charts = buildCharts(summary, sens, byStops);
    expect(Object.keys(charts).sort()).toEqual(
      [
        "by-stops.svg",
        "cost.svg",
        "fee.svg",
        "sensitivity-cost.svg",
        "sensitivity-multipark.svg",
        "sensitivity-walk.svg",
        "time.svg",
        "violations.svg",
        "walk.svg",
      ].sort(),
    );
    for (const svg of Object.values(charts)) expect(svg.startsWith("<svg")).toBe(true);
  });

  it("the report names the conditions and every table, and links every chart", () => {
    const report = buildReport(
      {
        seed: 7,
        scenarios: 3,
        solved: 3,
        skippedNoCandidates: 0,
        provider: "OSRM (пішки)",
        degradedScenarios: 0,
        generatedAt: "2026-11-07",
        commit: "abc1234",
        maxWalkMin: 12,
        candidateRadiusM: 900,
      },
      summary,
      paired,
      pairedAgainstB4(rows, MAIN_V, true),
      convenience(rows),
      summarize(rows, MAIN_V, multiParkingScenarios(rows)),
      sens,
      byStops,
    );
    for (const text of [
      "seed `7`",
      "abc1234",
      "B4 проти базових",
      "Чутливість",
      "За кількістю точок",
      "Обмеження",
    ]) {
      expect(report).toContain(text);
    }
    for (const chart of Object.keys(buildCharts(summary, sens, byStops))) {
      expect(report, chart).toContain(`charts/${chart}`);
    }
  });
});
