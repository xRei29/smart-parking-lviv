// Runs the experiment of PLAN section 12: random scenarios in central Lviv, algorithms B1-B4,
// one common cost function, tables and charts.
//
//   pnpm experiments:run                      300 scenarios, real OSRM walking times
//   pnpm experiments:run -- --n 20            a quick trial
//   pnpm experiments:run -- --provider haversine   without OSRM (straight line x 1.3)
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_OPTIMIZER_CONFIG,
  HaversineProvider,
  VALUE_PRESETS,
  collectCandidateIndices,
  feeWithHolidays,
  memoizedFee,
  rankAllGroups,
  rankGroup,
  type Candidate,
  type DriveFn,
  type PlanningInput,
} from "@smart-parking/domain";
import { createDb } from "../../../apps/api/src/db/client.js";
import { FallbackDistanceProvider } from "../../../apps/api/src/modules/plans/distance/fallback.js";
import { OsrmProvider } from "../../../apps/api/src/modules/plans/distance/osrm.js";
import { candidateRadiusM } from "../../../apps/api/src/modules/plans/service.js";
import { createPlansRepo, type CandidateRow } from "../../../apps/api/src/modules/plans/repo.js";
import {
  MAIN_V,
  SENSITIVITY_VALUES,
  buildCharts,
  buildReport,
  byNumberOfStops,
  byStopsCsv,
  pairedAgainstB4,
  pairedCsv,
  convenience,
  convenienceCsv,
  resultsCsv,
  sensitivity,
  sensitivityCsv,
  multiParkingScenarios,
  summarize,
  summaryCsv,
  type ResultRow,
} from "./analysis.js";
import {
  B2_RADIUS_M,
  runB1,
  runB2,
  runB3,
  runB4,
  runB4c,
  type AlgoId,
  type Outcome,
} from "./algorithms.js";
import { INFEASIBLE, evaluateChoices } from "./evaluate.js";
import { generateScenarios } from "./scenarios.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "../../..");

/** The same numbers as POST /plans uses, so that the experiment measures the real planner. */
const MAX_CANDIDATES = 400;
const MAX_WALK_MIN = 15;
const TOP_K = 5;
const DEFAULT_SEED = 20261107;

interface Args {
  n: number;
  seed: number;
  provider: "osrm" | "haversine";
  out: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    n: 300,
    seed: DEFAULT_SEED,
    provider: "osrm",
    out: resolve(ROOT, "docs/experiments"),
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--n" && value) args.n = Number(value);
    else if (flag === "--seed" && value) args.seed = Number(value);
    else if (flag === "--provider" && (value === "osrm" || value === "haversine"))
      args.provider = value;
    else if (flag === "--out" && value) args.out = resolve(value);
    else continue;
    i++;
  }
  if (!Number.isInteger(args.n) || args.n < 1) throw new Error("--n must be a positive integer");
  return args;
}

const toCandidate = (row: CandidateRow): Candidate => ({
  id: row.id,
  siteId: row.siteId,
  lat: row.lat,
  lng: row.lng,
  tariff: row.tariff,
  occupancy: row.occupancy,
});

function gitCommit(): string | null {
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

/** Runs `fn` and returns its result with the time it took, milliseconds. */
function timed<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) throw new Error("DATABASE_URL is not set (copy .env.example to .env)");

  const db = createDb(databaseUrl);
  const repo = createPlansRepo(db);
  const osrm = new OsrmProvider({
    footUrl: process.env["OSRM_FOOT_URL"] ?? "http://localhost:5001",
    carUrl: process.env["OSRM_CAR_URL"] ?? "http://localhost:5002",
    timeoutMs: 10_000,
    cooldownMs: 0,
  });
  const holidays = new Set(await repo.holidays());
  const scenarios = generateScenarios(args.n, args.seed);

  const rows: ResultRow[] = [];
  let solved = 0;
  let skipped = 0;
  let degraded = 0;
  const started = Date.now();

  for (const scenario of scenarios) {
    const arrivalAt = new Date(scenario.arrivalAt);
    const found = await repo.candidatesNear(
      scenario.stops,
      candidateRadiusM(MAX_WALK_MIN),
      MAX_CANDIDATES,
    );
    if (found.length === 0) {
      skipped++;
      continue;
    }

    // One provider per scenario: `degraded` tells whether OSRM answered all of it.
    const distance =
      args.provider === "osrm"
        ? new FallbackDistanceProvider(osrm, new HaversineProvider())
        : new FallbackDistanceProvider(new HaversineProvider(), new HaversineProvider());
    const candidates = found.map(toCandidate);
    const [walkToStops, walkBetweenStops] = await Promise.all([
      distance.walkMatrix(found, scenario.stops),
      distance.walkMatrix(scenario.stops, scenario.stops),
    ]);

    const input: PlanningInput = {
      stops: scenario.stops,
      candidates,
      walkToStops,
      walkBetweenStops,
      valuePerMin: MAIN_V,
      maxWalkMin: MAX_WALK_MIN,
      holidays,
    };
    const fee = memoizedFee(feeWithHolidays(holidays)).fee;

    // Rankings for every value of v, then ONE driving-time matrix for the parkings they use.
    const rankingByV = new Map(
      SENSITIVITY_VALUES.map((v) => [
        v,
        rankAllGroups({ ...input, valuePerMin: v }, arrivalAt, TOP_K, fee),
      ]),
    );
    const used = collectCandidateIndices([...rankingByV.values()]);
    const position = new Map(used.map((index, i) => [index, i]));
    const driveMatrix =
      used.length > 1
        ? await distance.driveMatrix(
            used.map((i) => found[i]!),
            used.map((i) => found[i]!),
          )
        : [[0]];
    const drive: DriveFn = (from, to) => driveMatrix[position.get(from)!]![position.get(to)!]!;
    if (distance.degraded) degraded++;

    // Time of the algorithms for the main v (the domain work only, without OSRM and the database).
    const times: Record<AlgoId, number> = { B1: 0, B2: 0, B3: 0, B4: 0, B4c: 0 };
    {
      const mainInput = { ...input, valuePerMin: MAIN_V };
      const freshFee = () => memoizedFee(feeWithHolidays(holidays)).fee;
      times.B1 = timed(() => runB1(mainInput)).ms;
      times.B2 = timed(() => runB2(mainInput)).ms;
      times.B3 = timed(() =>
        rankGroup(
          mainInput,
          mainInput.stops.map((_, i) => i),
          arrivalAt,
          1,
          freshFee(),
        ),
      ).ms;
      const f = freshFee();
      times.B4 = timed(() => {
        const values = [...VALUE_PRESETS];
        const rankings = values.map((v) =>
          rankAllGroups({ ...mainInput, valuePerMin: v }, arrivalAt, TOP_K, f),
        );
        return runB4(mainInput, arrivalAt, values, rankings, drive, f);
      }).ms;
      const fc = freshFee();
      times.B4c = timed(() => {
        const values = [...VALUE_PRESETS];
        const rankings = values.map((v) =>
          rankAllGroups({ ...mainInput, valuePerMin: v }, arrivalAt, TOP_K, fc),
        );
        return runB4c(mainInput, arrivalAt, values, rankings, drive, fc);
      }).ms;
    }

    for (const v of SENSITIVITY_VALUES) {
      const inputV: PlanningInput = { ...input, valuePerMin: v };
      const values = [...new Set<number>([...VALUE_PRESETS, v])];
      const rankingsOf = values.map((value) =>
        rankingByV.get(value as (typeof SENSITIVITY_VALUES)[number])!,
      );
      const outcomes: Record<AlgoId, Outcome> = {
        B1: runB1(inputV),
        B2: runB2(inputV, B2_RADIUS_M),
        B3: runB3(inputV, arrivalAt, fee),
        B4: runB4(inputV, arrivalAt, values, rankingsOf, drive, fee),
        B4c: runB4c(inputV, arrivalAt, values, rankingsOf, drive, fee),
      };
      for (const algo of ["B1", "B2", "B3", "B4", "B4c"] as const) {
        const choices = outcomes[algo].choices;
        const evaluated = choices
          ? evaluateChoices(inputV, choices, arrivalAt, drive, MAX_WALK_MIN, fee)
          : INFEASIBLE;
        rows.push({
          scenario: scenario.id,
          algo,
          v,
          nStops: scenario.stops.length,
          nCandidates: candidates.length,
          arrivalHour: Number(scenario.arrivalAt.slice(11, 13)),
          weekday: ((Number(scenario.arrivalAt.slice(8, 10)) - 9) % 7) + 1,
          feasible: evaluated.feasible,
          k: evaluated.k,
          totalCost: evaluated.totalCost,
          feeUah: evaluated.feeUah,
          walkMin: evaluated.walkMin,
          driveMin: evaluated.driveMin,
          maxWalkToStopMin: evaluated.maxWalkToStopMin,
          maxLegMin: evaluated.maxLegMin,
          violatesMaxWalk: evaluated.violatesMaxWalk,
          computeMs: v === MAIN_V ? times[algo] : null,
        });
      }
    }
    solved++;
    if (solved % 25 === 0) {
      const elapsed = (Date.now() - started) / 1000;
      console.log(`${solved}/${scenarios.length} scenarios, ${elapsed.toFixed(0)} s`);
    }
  }
  await db.destroy();

  // --- write everything -----------------------------------------------------------------------
  const summary = summarize(rows);
  const paired = pairedAgainstB4(rows);
  const pairedValid = pairedAgainstB4(rows, MAIN_V, true);
  const price = convenience(rows);
  const multi = summarize(rows, MAIN_V, multiParkingScenarios(rows));
  const sens = sensitivity(rows);
  const byStops = byNumberOfStops(rows);
  const charts = buildCharts(summary, sens, byStops);
  const generatedAt = new Date().toISOString().slice(0, 10);
  const providerName =
    args.provider === "osrm"
      ? "OSRM, профіль foot (реальна дорожня мережа)"
      : "оцінка за прямою × 1,3";

  const files: Record<string, string> = {
    "results.csv": resultsCsv(rows),
    "summary.csv": summaryCsv(summary),
    "paired.csv": pairedCsv(paired),
    "paired-valid.csv": pairedCsv(pairedValid),
    "convenience.csv": convenienceCsv(price),
    "summary-multi-parking.csv": summaryCsv(multi),
    "sensitivity.csv": sensitivityCsv(sens),
    "by-stops.csv": byStopsCsv(byStops),
    "scenarios.json": JSON.stringify(scenarios, null, 1) + "\n",
    "config.json":
      JSON.stringify(
        {
          seed: args.seed,
          scenarios: args.n,
          solved,
          skippedNoCandidates: skipped,
          provider: args.provider,
          degradedScenarios: degraded,
          generatedAt,
          commit: gitCommit(),
          mainValuePerMin: MAIN_V,
          sensitivityValues: SENSITIVITY_VALUES,
          presets: VALUE_PRESETS,
          maxWalkMin: MAX_WALK_MIN,
          candidateRadiusM: candidateRadiusM(MAX_WALK_MIN),
          maxCandidates: MAX_CANDIDATES,
          topK: TOP_K,
          b2RadiusM: B2_RADIUS_M,
          optimizer: DEFAULT_OPTIMIZER_CONFIG,
        },
        null,
        2,
      ) + "\n",
    "REPORT.md": buildReport(
      {
        seed: args.seed,
        scenarios: args.n,
        solved,
        skippedNoCandidates: skipped,
        provider: providerName,
        degradedScenarios: degraded,
        generatedAt,
        commit: gitCommit(),
        maxWalkMin: MAX_WALK_MIN,
        candidateRadiusM: candidateRadiusM(MAX_WALK_MIN),
      },
      summary,
      paired,
      pairedValid,
      price,
      multi,
      sens,
      byStops,
    ),
  };

  mkdirSync(resolve(args.out, "charts"), { recursive: true });
  for (const [name, content] of Object.entries(files))
    writeFileSync(resolve(args.out, name), content);
  for (const [name, svg] of Object.entries(charts)) {
    writeFileSync(resolve(args.out, "charts", name), svg);
  }

  console.log(
    `\nDone: ${solved} scenarios solved, ${skipped} skipped, ${degraded} with degraded distances.`,
  );
  console.log(`Files written to ${args.out}`);
  console.table(
    summary.map((s) => ({
      algo: s.algo,
      cost: Number(s.meanCost.toFixed(2)),
      fee: Number(s.meanFee.toFixed(2)),
      walk: Number(s.meanWalk.toFixed(1)),
      "k>1 %": Number((s.shareMultiPark * 100).toFixed(1)),
      "viol. %": Number((s.shareViolatesMaxWalk * 100).toFixed(1)),
      "p95 ms": Number(s.computeP95Ms.toFixed(2)),
    })),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
