// Turns the raw rows of the experiment into the tables, charts and the report.
import { ALGORITHMS, type AlgoId } from "./algorithms.js";
import { barChartSvg, lineChartSvg, type BarChart, toCsv } from "./report.js";
import { ci95, comparePaired, mean, median, percentile } from "./stats.js";

/** The value of one minute used in the main table (the "balanced" preset). */
export const MAIN_V = 1.5;
/** The values for the sensitivity analysis (PLAN: 0.5 ... 4). */
export const SENSITIVITY_VALUES = [0.5, 1, 1.5, 2.5, 4] as const;

export interface ResultRow {
  scenario: number;
  algo: AlgoId;
  v: number;
  nStops: number;
  nCandidates: number;
  arrivalHour: number;
  /** ISO weekday, 1 = Monday. */
  weekday: number;
  feasible: boolean;
  k: number;
  totalCost: number;
  feeUah: number;
  walkMin: number;
  driveMin: number;
  maxWalkToStopMin: number;
  violatesMaxWalk: boolean;
  /** Only measured for the main value of v. */
  computeMs: number | null;
}

const ALGO_IDS = ALGORITHMS.map((a) => a.id);
const algoName = (id: AlgoId): string => ALGORITHMS.find((a) => a.id === id)!.name;

/** Scenario ids that every algorithm could solve at this v: all tables compare these. */
export function commonScenarios(rows: readonly ResultRow[], v: number): Set<number> {
  const byScenario = new Map<number, Set<AlgoId>>();
  for (const row of rows) {
    if (row.v !== v || !row.feasible) continue;
    const set = byScenario.get(row.scenario) ?? new Set<AlgoId>();
    set.add(row.algo);
    byScenario.set(row.scenario, set);
  }
  return new Set(
    [...byScenario].filter(([, algos]) => ALGO_IDS.every((a) => algos.has(a))).map(([id]) => id),
  );
}

/** Rows of one algorithm at one v, restricted to the common scenarios, ordered by scenario. */
function column(
  rows: readonly ResultRow[],
  algo: AlgoId,
  v: number,
  common: ReadonlySet<number>,
): ResultRow[] {
  return rows
    .filter((r) => r.algo === algo && r.v === v && common.has(r.scenario))
    .sort((a, b) => a.scenario - b.scenario);
}

export interface SummaryRow {
  algo: AlgoId;
  name: string;
  scenarios: number;
  feasible: number;
  commonScenarios: number;
  meanCost: number;
  ci95Cost: number;
  medianCost: number;
  p90Cost: number;
  meanFee: number;
  meanWalk: number;
  meanDrive: number;
  shareMultiPark: number;
  shareViolatesMaxWalk: number;
  /** Plans that respect the walking limit, and their mean cost. */
  validPlans: number;
  meanCostValid: number;
  computeP50Ms: number;
  computeP95Ms: number;
}

export function summarize(rows: readonly ResultRow[], v = MAIN_V): SummaryRow[] {
  const common = commonScenarios(rows, v);
  return ALGO_IDS.map((algo) => {
    const all = rows.filter((r) => r.algo === algo && r.v === v);
    const col = column(rows, algo, v, common);
    const times = all.map((r) => r.computeMs).filter((t): t is number => t !== null);
    const share = (pick: (r: ResultRow) => boolean) =>
      col.length === 0 ? NaN : col.filter(pick).length / col.length;
    return {
      algo,
      name: algoName(algo),
      scenarios: all.length,
      feasible: all.filter((r) => r.feasible).length,
      commonScenarios: col.length,
      meanCost: mean(col.map((r) => r.totalCost)),
      ci95Cost: ci95(col.map((r) => r.totalCost)),
      medianCost: median(col.map((r) => r.totalCost)),
      p90Cost: percentile(
        col.map((r) => r.totalCost),
        90,
      ),
      meanFee: mean(col.map((r) => r.feeUah)),
      meanWalk: mean(col.map((r) => r.walkMin)),
      meanDrive: mean(col.map((r) => r.driveMin)),
      shareMultiPark: share((r) => r.k > 1),
      shareViolatesMaxWalk: share((r) => r.violatesMaxWalk),
      validPlans: col.filter((r) => !r.violatesMaxWalk).length,
      meanCostValid: mean(col.filter((r) => !r.violatesMaxWalk).map((r) => r.totalCost)),
      computeP50Ms: percentile(times, 50),
      computeP95Ms: percentile(times, 95),
    };
  });
}

export interface PairedRow {
  baseline: AlgoId;
  n: number;
  meanDifference: number;
  ci95: number;
  /** How much cheaper B4 is than the baseline on average, percent of the baseline's mean cost. */
  savingPercent: number;
  b4Wins: number;
  ties: number;
  b4Losses: number;
}

/** B4 against each baseline on the same scenarios. */
export function pairedAgainstB4(
  rows: readonly ResultRow[],
  v = MAIN_V,
  /** Compare only on scenarios where the baseline respected the walking limit. */
  validOnly = false,
): PairedRow[] {
  const common = commonScenarios(rows, v);
  return (["B1", "B2", "B3"] as const).map((baseline) => {
    const baseColumn = column(rows, baseline, v, common);
    const keep = new Set(
      baseColumn.filter((r) => !validOnly || !r.violatesMaxWalk).map((r) => r.scenario),
    );
    const b4 = column(rows, "B4", v, keep).map((r) => r.totalCost);
    const base = baseColumn.filter((r) => keep.has(r.scenario)).map((r) => r.totalCost);
    const c = comparePaired(b4, base);
    return {
      baseline,
      n: c.n,
      meanDifference: c.meanDifference,
      ci95: c.ci95,
      savingPercent: (-c.meanDifference / mean(base)) * 100,
      b4Wins: c.wins,
      ties: c.ties,
      b4Losses: c.losses,
    };
  });
}

export interface SensitivityRow {
  v: number;
  algo: AlgoId;
  meanCost: number;
  meanFee: number;
  meanWalk: number;
  shareMultiPark: number;
}

export function sensitivity(rows: readonly ResultRow[]): SensitivityRow[] {
  const out: SensitivityRow[] = [];
  for (const v of SENSITIVITY_VALUES) {
    const common = commonScenarios(rows, v);
    for (const algo of ALGO_IDS) {
      const col = column(rows, algo, v, common);
      out.push({
        v,
        algo,
        meanCost: mean(col.map((r) => r.totalCost)),
        meanFee: mean(col.map((r) => r.feeUah)),
        meanWalk: mean(col.map((r) => r.walkMin)),
        shareMultiPark: col.length === 0 ? NaN : col.filter((r) => r.k > 1).length / col.length,
      });
    }
  }
  return out;
}

export interface ByStopsRow {
  nStops: number;
  algo: AlgoId;
  scenarios: number;
  meanCost: number;
  shareMultiPark: number;
}

export function byNumberOfStops(rows: readonly ResultRow[], v = MAIN_V): ByStopsRow[] {
  const common = commonScenarios(rows, v);
  const out: ByStopsRow[] = [];
  for (let nStops = 1; nStops <= 5; nStops++) {
    for (const algo of ALGO_IDS) {
      const col = column(rows, algo, v, common).filter((r) => r.nStops === nStops);
      out.push({
        nStops,
        algo,
        scenarios: col.length,
        meanCost: mean(col.map((r) => r.totalCost)),
        shareMultiPark: col.length === 0 ? NaN : col.filter((r) => r.k > 1).length / col.length,
      });
    }
  }
  return out;
}

// --- files -----------------------------------------------------------------------------------

export function resultsCsv(rows: readonly ResultRow[]): string {
  return toCsv(
    [
      "scenario",
      "algo",
      "v",
      "n_stops",
      "n_candidates",
      "arrival_hour",
      "weekday",
      "feasible",
      "k",
      "total_cost_uah",
      "fee_uah",
      "walk_min",
      "drive_min",
      "max_walk_to_stop_min",
      "violates_max_walk",
      "compute_ms",
    ],
    rows.map((r) => [
      r.scenario,
      r.algo,
      r.v,
      r.nStops,
      r.nCandidates,
      r.arrivalHour,
      r.weekday,
      r.feasible,
      r.k,
      r.totalCost,
      r.feeUah,
      r.walkMin,
      r.driveMin,
      r.maxWalkToStopMin,
      r.violatesMaxWalk,
      r.computeMs,
    ]),
  );
}

export function summaryCsv(summary: readonly SummaryRow[]): string {
  return toCsv(
    [
      "algo",
      "name",
      "scenarios",
      "feasible",
      "common_scenarios",
      "mean_cost_uah",
      "ci95_cost",
      "median_cost_uah",
      "p90_cost_uah",
      "mean_fee_uah",
      "mean_walk_min",
      "mean_drive_min",
      "share_multi_parking",
      "share_violates_max_walk",
      "valid_plans",
      "mean_cost_valid_uah",
      "compute_p50_ms",
      "compute_p95_ms",
    ],
    summary.map((s) => [
      s.algo,
      s.name,
      s.scenarios,
      s.feasible,
      s.commonScenarios,
      s.meanCost,
      s.ci95Cost,
      s.medianCost,
      s.p90Cost,
      s.meanFee,
      s.meanWalk,
      s.meanDrive,
      s.shareMultiPark,
      s.shareViolatesMaxWalk,
      s.validPlans,
      s.meanCostValid,
      s.computeP50Ms,
      s.computeP95Ms,
    ]),
  );
}

export function pairedCsv(paired: readonly PairedRow[]): string {
  return toCsv(
    [
      "baseline",
      "n",
      "mean_difference_uah",
      "ci95",
      "saving_percent",
      "b4_wins",
      "ties",
      "b4_losses",
    ],
    paired.map((p) => [
      p.baseline,
      p.n,
      p.meanDifference,
      p.ci95,
      p.savingPercent,
      p.b4Wins,
      p.ties,
      p.b4Losses,
    ]),
  );
}

export function sensitivityCsv(rows: readonly SensitivityRow[]): string {
  return toCsv(
    ["v", "algo", "mean_cost_uah", "mean_fee_uah", "mean_walk_min", "share_multi_parking"],
    rows.map((r) => [r.v, r.algo, r.meanCost, r.meanFee, r.meanWalk, r.shareMultiPark]),
  );
}

export function byStopsCsv(rows: readonly ByStopsRow[]): string {
  return toCsv(
    ["n_stops", "algo", "scenarios", "mean_cost_uah", "share_multi_parking"],
    rows.map((r) => [r.nStops, r.algo, r.scenarios, r.meanCost, r.shareMultiPark]),
  );
}

// --- charts ----------------------------------------------------------------------------------

export interface Charts {
  [fileName: string]: string;
}

export function buildCharts(
  summary: readonly SummaryRow[],
  sens: readonly SensitivityRow[],
  byStops: readonly ByStopsRow[],
): Charts {
  const labels = summary.map((s) => s.algo);
  const bar = (chart: Omit<BarChart, "labels">): string => barChartSvg({ ...chart, labels });

  const lines = (
    title: string,
    description: string,
    xLabel: string,
    yLabel: string,
    rows: { x: number; algo: AlgoId; y: number }[],
    algos: readonly AlgoId[] = ALGO_IDS,
  ): string =>
    lineChartSvg({
      title,
      description,
      xLabel,
      yLabel,
      series: algos.map((algo) => ({
        name: algo,
        points: rows.filter((r) => r.algo === algo).map(({ x, y }) => ({ x, y })),
      })),
    });

  return {
    "cost.svg": bar({
      title: `Середня сумарна вартість (v = ${MAIN_V} грн/хв)`,
      description:
        "Середня сумарна вартість плану за єдиною функцією вартості для чотирьох алгоритмів, з 95% довірчим інтервалом.",
      yLabel: "грн",
      values: summary.map((s) => s.meanCost),
      errors: summary.map((s) => s.ci95Cost),
    }),
    "fee.svg": bar({
      title: "Середня плата за паркування",
      description: "Середня плата за паркування за алгоритмами.",
      yLabel: "грн",
      values: summary.map((s) => s.meanFee),
    }),
    "walk.svg": bar({
      title: "Середня ходьба пішки (туди й назад)",
      description: "Середній час ходьби від парковки до точок і назад за алгоритмами.",
      yLabel: "хвилин",
      values: summary.map((s) => s.meanWalk),
    }),
    "violations.svg": bar({
      title: "Частка планів із порушенням ліміту ходьби",
      description:
        "Частка сценаріїв, у яких якась точка далі від парковки, ніж дозволений ліміт ходьби.",
      yLabel: "%",
      values: summary.map((s) => s.shareViolatesMaxWalk * 100),
    }),
    "time.svg": bar({
      title: "Час розрахунку, p95 (без запитів до OSRM)",
      description: "95-й процентиль часу розрахунку алгоритму за сценаріями.",
      yLabel: "мс",
      values: summary.map((s) => s.computeP95Ms),
    }),
    "sensitivity-cost.svg": lines(
      "Чутливість: вартість плану залежно від ціни хвилини",
      "Середня сумарна вартість за алгоритмами для різних значень ціни хвилини v.",
      "ціна хвилини v, грн",
      "грн",
      sens.map((r) => ({ x: r.v, algo: r.algo, y: r.meanCost })),
    ),
    "sensitivity-walk.svg": lines(
      "Чутливість: ходьба залежно від ціни хвилини",
      "Середній час ходьби за алгоритмами для різних значень v.",
      "ціна хвилини v, грн",
      "хвилин",
      sens.map((r) => ({ x: r.v, algo: r.algo, y: r.meanWalk })),
    ),
    "sensitivity-multipark.svg": lines(
      "Чутливість: частка планів із кількома парковками (B4)",
      "Частка сценаріїв, де повний алгоритм радить більше однієї парковки, залежно від v.",
      "ціна хвилини v, грн",
      "% сценаріїв",
      sens.map((r) => ({ x: r.v, algo: r.algo, y: r.shareMultiPark * 100 })),
      ["B4"],
    ),
    "by-stops.svg": lines(
      "Вартість залежно від кількості точок",
      "Середня сумарна вартість за алгоритмами для сценаріїв з 1–5 точками.",
      "кількість точок",
      "грн",
      byStops.map((r) => ({ x: r.nStops, algo: r.algo, y: r.meanCost })),
    ),
  };
}

// --- the report ------------------------------------------------------------------------------

const n2 = (x: number): string => (Number.isFinite(x) ? x.toFixed(2) : "—");
const pct = (x: number): string => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");

export interface ReportContext {
  seed: number;
  scenarios: number;
  solved: number;
  skippedNoCandidates: number;
  provider: string;
  degradedScenarios: number;
  generatedAt: string;
  commit: string | null;
  maxWalkMin: number;
  candidateRadiusM: number;
}

export function buildReport(
  ctx: ReportContext,
  summary: readonly SummaryRow[],
  paired: readonly PairedRow[],
  pairedValid: readonly PairedRow[],
  sens: readonly SensitivityRow[],
  byStops: readonly ByStopsRow[],
): string {
  const pairedTable = (list: readonly PairedRow[]): string =>
    table(
      [
        "Базовий",
        "Сценаріїв",
        "Сер. різниця (B4 − база), грн",
        "± 95%",
        "Економія",
        "B4 кращий",
        "Однаково",
        "B4 гірший",
      ],
      list.map((p) => [
        p.baseline,
        String(p.n),
        n2(p.meanDifference),
        n2(p.ci95),
        `${n2(p.savingPercent)}%`,
        String(p.b4Wins),
        String(p.ties),
        String(p.b4Losses),
      ]),
    );
  const table = (header: string[], body: string[][]): string =>
    [
      `| ${header.join(" | ")} |`,
      `| ${header.map(() => "---").join(" | ")} |`,
      ...body.map((row) => `| ${row.join(" | ")} |`),
    ].join("\n");

  const common = summary[0]?.commonScenarios ?? 0;

  return `# Результати експериментів (B1–B4)

Згенеровано скриптом \`scripts/experiments\`. **Не редагуйте вручну:** файл перезаписується під час запуску.

## Умови

- Сценаріїв: **${ctx.scenarios}** (seed \`${ctx.seed}\`), розв'язано ${ctx.solved}; без кандидатів поблизу: ${ctx.skippedNoCandidates}.
- У таблицях порівнюються сценарії, які змогли розв'язати **всі** чотири алгоритми: **${common}**.
- **Покриття:** ${summary.map((s) => `${s.algo} — ${s.feasible}/${s.scenarios}`).join(", ")}. Алгоритми з обмеженням ходьби (B3, B4) не мають права ставити авто далі за ліміт; якщо одна парковка не підходить для всіх точок, B3 не знаходить плану, а B4 ділить точки на групи.
- Сценарій: 1–5 точок у центрі Львова (перша — у колі 1,5 км від площі Ринок, кожна наступна — на 150–1500 м від попередньої), перебування 15–180 хв кроком 5, прибуття випадкового дня тижня 9–15.11.2026 між 07:00 і 22:00.
- Відстані пішки: ${ctx.provider}${ctx.degradedScenarios > 0 ? ` (для ${ctx.degradedScenarios} сценаріїв OSRM був недоступний, використано оцінку за прямою)` : ""}.
- Кандидати: до 400 найближчих у радіусі ${ctx.candidateRadiusM} м від точок. Ліміт ходьби до кожної точки: ${ctx.maxWalkMin} хв.
- **Єдина функція вартості** для всіх алгоритмів: \`Σ Cost(p, G) + v · (переїзди + перепаркування)\`, де \`Cost = Fee + v · (Walk + Search)\`. Ліміт ходьби **не** застосовується під час оцінювання, щоб B1 і B2 теж можна було оцінити; порушення рахуються окремо.
- Основна ціна хвилини v = ${MAIN_V} грн; чутливість — v ∈ {${SENSITIVITY_VALUES.join(", ")}}.
- Дата запуску: ${ctx.generatedAt}${ctx.commit ? `, коміт \`${ctx.commit}\`` : ""}.

Алгоритми: **B1** — кандидат, найближчий до центроїда точок; **B2** — найдешевша зона в радіусі 500 м від центроїда; **B3** — наша функція вартості, але завжди одна парковка; **B4** — повний алгоритм із групами (динамічне програмування) і пресетами v.

## Підсумок (v = ${MAIN_V})

${table(
  [
    "Алгоритм",
    "Розв'язано",
    "Сер. вартість, грн (± 95%)",
    "Медіана",
    "p90",
    "Плата, грн",
    "Ходьба, хв",
    "Переїзд, хв",
    "k > 1",
    "Порушення ліміту ходьби",
    "Сер. вартість допустимих планів, грн (n)",
    "Час p50 / p95, мс",
  ],
  summary.map((s) => [
    `${s.algo} ${s.name}`,
    `${s.feasible}/${s.scenarios}`,
    `${n2(s.meanCost)} ± ${n2(s.ci95Cost)}`,
    n2(s.medianCost),
    n2(s.p90Cost),
    n2(s.meanFee),
    n2(s.meanWalk),
    n2(s.meanDrive),
    pct(s.shareMultiPark),
    pct(s.shareViolatesMaxWalk),
    `${n2(s.meanCostValid)} (${s.validPlans})`,
    `${n2(s.computeP50Ms)} / ${n2(s.computeP95Ms)}`,
  ]),
)}

![Середня вартість](charts/cost.svg)

## B4 проти базових алгоритмів (парне порівняння на тих самих сценаріях)

Від'ємна різниця означає, що B4 дешевший.

${pairedTable(paired)}

### Лише там, де базовий алгоритм дотримався ліміту ходьби

B1 і B2 не знають про ліміт ходьби й можуть «виграти» за вартістю, змусивши водія йти пішки далі, ніж дозволено. Тут порівняння тільки на сценаріях, де базовий план допустимий.

${pairedTable(pairedValid)}

"Однаково" — різниця менша за 0,005 грн.

## Чутливість до ціни хвилини

${table(
  [
    "v, грн/хв",
    ...summary.map((s) => `${s.algo}: сер. вартість`),
    "B4: ходьба, хв",
    "B4: плата, грн",
    "B4: k > 1",
  ],
  [...new Set(sens.map((r) => r.v))].map((v) => {
    const at = (algo: AlgoId) => sens.find((r) => r.v === v && r.algo === algo)!;
    return [
      String(v),
      ...ALGO_IDS.map((a) => n2(at(a).meanCost)),
      n2(at("B4").meanWalk),
      n2(at("B4").meanFee),
      pct(at("B4").shareMultiPark),
    ];
  }),
)}

![Чутливість: вартість](charts/sensitivity-cost.svg)

![Чутливість: ходьба](charts/sensitivity-walk.svg)

![Чутливість: кілька парковок](charts/sensitivity-multipark.svg)

## За кількістю точок (v = ${MAIN_V})

${table(
  ["Точок", "Сценаріїв", ...ALGO_IDS.map((a) => `${a}: сер. вартість`), "B4: k > 1"],
  [1, 2, 3, 4, 5].map((nStops) => {
    const at = (algo: AlgoId) => byStops.find((r) => r.nStops === nStops && r.algo === algo)!;
    return [
      String(nStops),
      String(at("B4").scenarios),
      ...ALGO_IDS.map((a) => n2(at(a).meanCost)),
      pct(at("B4").shareMultiPark),
    ];
  }),
)}

![За кількістю точок](charts/by-stops.svg)

## Інші графіки

![Плата](charts/fee.svg)

![Ходьба](charts/walk.svg)

![Порушення ліміту ходьби](charts/violations.svg)

![Час розрахунку](charts/time.svg)

## Обмеження

- Завантаженість майданчиків **змодельована** (демо-дані), тарифи — демо-значення; висновки стосуються моделі, а не реального міста.
- Сценарії випадкові й не відтворюють реальних маршрутів водіїв; вони покривають і близькі, і далекі точки.
- Час розрахунку — лише робота алгоритму (рейтинг груп, динамічне програмування), без запитів до OSRM і БД.
- Усі алгоритми оцінюються моделлю вартості, яку оптимізує B3/B4, тому перевага B3/B4 над B1/B2 за цією метрикою очікувана; цікавіше порівняння B4 з B3 (ефект груп і кількох парковок).
`;
}
