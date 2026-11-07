// Load test of POST /plans (PLAN section 12): 20 parallel users for 30 seconds.
//
// The API must be running with the anonymous limit raised, or every request after the first
// 30 per minute gets 429:
//   PLANS_RATE_LIMIT_PER_MIN=100000 pnpm --filter @smart-parking/api start
//   pnpm experiments:load
//   pnpm experiments:load -- --connections 20 --duration 30 --url http://localhost:3000
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import autocannon from "autocannon";
import { generateScenarios } from "./scenarios.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "../../..");

interface Args {
  url: string;
  connections: number;
  duration: number;
  seed: number;
  out: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    url: "http://localhost:3000",
    connections: 20,
    duration: 30,
    seed: 20261107,
    out: resolve(ROOT, "docs/experiments"),
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--url" && value) args.url = value;
    else if (flag === "--connections" && value) args.connections = Number(value);
    else if (flag === "--duration" && value) args.duration = Number(value);
    else if (flag === "--seed" && value) args.seed = Number(value);
    else if (flag === "--out" && value) args.out = resolve(value);
    else continue;
    i++;
  }
  return args;
}

/** Summary of one autocannon run, in the numbers the report needs. */
export interface LoadSummary {
  connections: number;
  durationSec: number;
  requests: number;
  requestsPerSec: number;
  ok2xx: number;
  non2xx: number;
  errors: number;
  timeouts: number;
  latencyMs: { mean: number; p50: number; p90: number; p97_5: number; p99: number; max: number };
}

interface RunResult {
  requests: { total: number; average: number };
  latency: { mean: number; p50: number; p90: number; p97_5: number; p99: number; max: number };
  duration: number;
  connections: number;
  errors: number;
  timeouts: number;
  non2xx: number;
  "2xx": number;
}

export function summarizeRun(result: RunResult): LoadSummary {
  return {
    connections: result.connections,
    durationSec: result.duration,
    requests: result.requests.total,
    requestsPerSec: result.requests.average,
    ok2xx: result["2xx"],
    non2xx: result.non2xx,
    errors: result.errors,
    timeouts: result.timeouts,
    latencyMs: {
      mean: result.latency.mean,
      p50: result.latency.p50,
      p90: result.latency.p90,
      p97_5: result.latency.p97_5,
      p99: result.latency.p99,
      max: result.latency.max,
    },
  };
}

const f1 = (x: number): string => x.toFixed(1);

export function loadReport(summary: LoadSummary, url: string, generatedAt: string): string {
  const l = summary.latencyMs;
  return `# Навантажувальний тест POST /plans

Згенеровано скриптом \`scripts/experiments/src/load.ts\` (autocannon). **Не редагуйте вручну.**

- Адреса: \`${url}/plans\`, ${summary.connections} паралельних користувачів, ${summary.durationSec} с. Дата: ${generatedAt}.
- Запити: 20 різних сценаріїв (1–5 точок у центрі Львова, ті самі правила, що в експериментах) по колу; реальний OSRM і база даних.
- Запит рахує оптимізатор з усіма пресетами ціни хвилини й записує запит у \`plan_requests\`.

| Показник | Значення |
| --- | --- |
| Усього запитів | ${summary.requests} |
| Запитів за секунду | ${f1(summary.requestsPerSec)} |
| Успішних (2xx) | ${summary.ok2xx} |
| Не 2xx (у т. ч. 429) | ${summary.non2xx} |
| Помилок з'єднання / таймаутів | ${summary.errors} / ${summary.timeouts} |
| Затримка, сер. | ${f1(l.mean)} мс |
| Затримка p50 | ${f1(l.p50)} мс |
| Затримка p90 | ${f1(l.p90)} мс |
| Затримка p97,5 | ${f1(l.p97_5)} мс |
| Затримка p99 | ${f1(l.p99)} мс |
| Найбільша затримка | ${f1(l.max)} мс |

Ціль плану: відповідь менше 2 с. ${l.p97_5 < 2000 ? "У цьому запуску p97,5 вкладається в 2 с." : "У цьому запуску p97,5 перевищує 2 с."}
${summary.non2xx > 0 ? "\n**Увага:** є відповіді не 2xx. Якщо це 429, підніміть `PLANS_RATE_LIMIT_PER_MIN` і повторіть.\n" : ""}`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  const health = await fetch(`${args.url}/health`).catch(() => null);
  if (!health?.ok) {
    throw new Error(
      `The API is not reachable at ${args.url}. Start it first (see the header of this file).`,
    );
  }

  const scenarios = generateScenarios(20, args.seed);
  const requests = scenarios.map((s) => ({
    method: "POST" as const,
    path: "/plans",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      stops: s.stops,
      arrivalAt: s.arrivalAt,
      preferences: { valuePerMin: 1.5, maxWalkMin: 12 },
    }),
  }));

  console.log(
    `Load: ${args.connections} connections for ${args.duration} s against ${args.url}/plans ...`,
  );
  const result = (await autocannon({
    url: args.url,
    connections: args.connections,
    duration: args.duration,
    requests,
  })) as unknown as RunResult;

  const summary = summarizeRun(result);
  const generatedAt = new Date().toISOString().slice(0, 10);
  mkdirSync(args.out, { recursive: true });
  writeFileSync(
    resolve(args.out, "load.json"),
    JSON.stringify({ generatedAt, ...summary }, null, 2) + "\n",
  );
  writeFileSync(resolve(args.out, "LOAD.md"), loadReport(summary, args.url, generatedAt));
  console.log(loadReport(summary, args.url, generatedAt));
}

// Run only when started from the command line, not when the tests import this file.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
