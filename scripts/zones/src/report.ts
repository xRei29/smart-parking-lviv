// Builds the zone report (docs/generated-sites-report.md), prints a summary to the console and writes
// a styled GeoJSON of the coverage that can be opened on https://geojson.io.
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { CONFIG, type Tier, type ZoneCluster } from "./config.js";
import { dist, pointInPolygons, type XY } from "./geo.js";
import type { GeneratedZone, GenerationResult } from "./types.js";

const CLUSTER_TITLES: Record<ZoneCluster, string> = {
  center: "center — центр (площа Ринок)",
  drahomanova: "drahomanova — Драгоманова та пр. Шевченка",
  "chervonoi-kalyny": "chervonoi-kalyny — пр. Червоної Калини",
  city: "city — решта міста",
};
const CLUSTERS: ZoneCluster[] = ["center", "drahomanova", "chervonoi-kalyny", "city"];
const TIERS: Tier[] = ["A", "B", "C"];
const TIER_COLORS: Record<Tier, string> = { A: "#d73027", B: "#fdae61", C: "#4575b4" };

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);
const fmt1 = (n: number): string => n.toFixed(1);

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

function table(headers: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]): string => `| ${cells.join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

interface Gap {
  at: [lat: number, lon: number];
  distanceM: number;
  label: string;
}

/** Greedy grouping: take the worst point, drop everything near it, repeat. */
function worstSpots(
  points: { xy: XY; distanceM: number; label: string }[],
  toLatLon: (xy: XY) => [number, number],
  separationM: number,
  limit: number,
): Gap[] {
  const sorted = [...points].sort((a, b) => b.distanceM - a.distanceM);
  const picked: typeof points = [];
  for (const p of sorted) {
    if (picked.length >= limit) break;
    if (picked.every((q) => dist(p.xy, q.xy) > separationM)) picked.push(p);
  }
  return picked.map((p) => ({ at: toLatLon(p.xy), distanceM: p.distanceM, label: p.label }));
}

export async function writeReports(
  result: GenerationResult,
  files: { reportFile: string; coverageFile: string },
): Promise<void> {
  const { zones, projection } = result;
  const toLatLon = (xy: XY): [number, number] => {
    const [lon, lat] = projection.toLonLat(xy);
    return [Number(lat.toFixed(5)), Number(lon.toFixed(5))];
  };

  // ---- totals ----
  const lengths = zones.map((z) => z.lengthM);
  const sortedLengths = [...lengths].sort((a, b) => a - b);
  const totalLengthKm = sum(lengths) / 1000;
  const totalEffKm = sum(zones.map((z) => z.effectiveLengthM)) / 1000;
  const totalCapacity = sum(zones.map((z) => z.capacity));
  const totalCandidates = sum(zones.map((z) => z.candidates));

  // ---- by cluster / tier ----
  const group = (pick: (z: GeneratedZone) => boolean): GeneratedZone[] => zones.filter(pick);
  const clusterRows = CLUSTERS.map((cluster) => {
    const items = group((z) => z.cluster === cluster);
    const byTier = TIERS.map((t) => items.filter((z) => z.tier === t).length);
    return [
      CLUSTER_TITLES[cluster],
      items.length,
      ...byTier,
      fmt1(sum(items.map((z) => z.lengthM)) / 1000),
      sum(items.map((z) => z.capacity)),
    ];
  });
  clusterRows.push([
    "**Разом**",
    zones.length,
    ...TIERS.map((t) => zones.filter((z) => z.tier === t).length),
    fmt1(totalLengthKm),
    totalCapacity,
  ]);
  const tierRows = TIERS.map((t) => {
    const items = group((z) => z.tier === t);
    return [
      t,
      items.length,
      fmt1(sum(items.map((z) => z.lengthM)) / 1000),
      fmt1(sum(items.map((z) => z.effectiveLengthM)) / 1000),
      sum(items.map((z) => z.capacity)),
      sum(items.map((z) => z.candidates)),
    ];
  });

  // ---- length histogram ----
  const binSize = 20;
  const histogram: (string | number)[][] = [];
  for (let from = CONFIG.zoneLengthM.min; from < CONFIG.zoneLengthM.max; from += binSize) {
    const to = from + binSize;
    const count = lengths.filter(
      (l) => l >= from && (to >= CONFIG.zoneLengthM.max ? l <= to : l < to),
    ).length;
    histogram.push([`${from}–${to}`, count, "█".repeat(Math.round((count / zones.length) * 100))]);
  }

  // ---- coverage ----
  const zoneMids = zones.map((z) => z.mid);
  const nearestZone = (p: XY): number => Math.min(...zoneMids.map((m) => dist(p, m)));
  const poolDistances = result.pool.map((s) => ({
    xy: s.mid,
    distanceM: nearestZone(s.mid),
    label: s.name,
  }));
  const sortedPool = poolDistances.map((p) => p.distanceM).sort((a, b) => a - b);
  const within = (m: number): string =>
    `${((sortedPool.filter((d) => d <= m).length / sortedPool.length) * 100).toFixed(1)}%`;
  const weakSpots = worstSpots(
    poolDistances.filter((p) => p.distanceM > CONFIG.coverageGapM),
    toLatLon,
    600,
    10,
  );

  // City areas with no eligible road nearby (parks, forests, industrial areas, unnamed streets).
  const allPoints = result.cityPolygons.flatMap((p) => p[0]!);
  const xs = allPoints.map((p) => p[0]);
  const ys = allPoints.map((p) => p[1]);
  const gridGaps: { xy: XY; distanceM: number; label: string }[] = [];
  let gridPoints = 0;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += CONFIG.coverageGridM) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += CONFIG.coverageGridM) {
      const p: XY = [x, y];
      if (!pointInPolygons(p, result.cityPolygons)) continue;
      gridPoints++;
      let nearest = Infinity;
      let name = "";
      for (const s of result.pool) {
        const d = dist(p, s.mid);
        if (d < nearest) {
          nearest = d;
          name = s.name;
        }
      }
      if (nearest > 500)
        gridGaps.push({ xy: p, distanceM: nearest, label: `nearest street: ${name}` });
    }
  }
  const gapShare = gridPoints ? (gridGaps.length / gridPoints) * 100 : 0;
  const roadGaps = worstSpots(gridGaps, toLatLon, 1000, 10);

  // ---- markdown ----
  const notes: string[] = [];
  if (result.shortage > 0) {
    notes.push(
      `- ⚠ Не вдалося набрати ${CONFIG.targetZones} зон: бракує ${result.shortage}. Придатних ділянок доріг замало, дані не вигадувалися.`,
    );
  }
  for (const c of result.clusters) {
    if (c.shortage > 0) {
      notes.push(
        `- ⚠ Кластер ${c.id}: бракує ${c.shortage} зон до мінімуму ${CONFIG.minClusterZones}.`,
      );
    }
    if (c.radiusM > c.startRadiusM) {
      notes.push(
        `- Кластер ${c.id}: радіус пошуку збільшено з ${c.startRadiusM} до ${c.radiusM} м, бо ближче було замало придатних ділянок (пішохідні вулиці, заборона паркування, замало довжини).`,
      );
    }
  }
  if (roadGaps.length > 0) {
    notes.push(
      `- ${gapShare.toFixed(1)}% території міста (сітка ${CONFIG.coverageGridM} м) далі ніж 500 м від будь-якої придатної вулиці — зони там не створювалися (парки, ліси, промзони, безіменні вулиці).`,
    );
  }
  if (notes.length === 0) notes.push("- Проблем з даними не виявлено.");

  const skippedRows = Object.entries(result.skippedKm)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, km]) => [reason, fmt1(km)]);

  const md = `# Звіт про згенеровані демо-зони

> **Демо-дані.** Зони згенеровані скриптом \`pnpm zones:generate\` з доріг OpenStreetMap і не є реальними «синіми лініями» Львова.
> Буфери виключень (${CONFIG.crossingBufferM} / ${CONFIG.junctionBufferM} / ${CONFIG.drivewayBufferM} м) — демо-плейсхолдери, не взяті з ПДР чи правил міста.
> Файл генерується автоматично; не редагуйте його вручну.

## Підсумок

${table(
  ["Показник", "Значення"],
  [
    ["Зон (ціль " + CONFIG.targetZones + ")", zones.length],
    ["Площа міста (за межею OSM), км²", fmt1(result.cityAreaKm2)],
    ["Придатних доріг у місті (primary…residential), км", fmt1(result.eligibleKm)],
    ["Сумарна довжина зон, км", fmt1(totalLengthKm)],
    ["Сумарна ефективна довжина (без виключень), км", fmt1(totalEffKm)],
    ["Загальна місткість, місць", totalCapacity],
    ["Кандидатів паркування (оцінка для бази)", totalCandidates],
    ["Seed генератора", CONFIG.seed],
  ],
)}

## Кластери і tier

Tier за відстанню до центру міста (площа Ринок): A ≤ ${CONFIG.tiers.aMaxM} м, B ≤ ${CONFIG.tiers.bMaxM} м, C далі.

${table(["Кластер", "Зон", "A", "B", "C", "Довжина, км", "Місць"], clusterRows)}

Гарантія для демо-кластерів: щонайменше ${CONFIG.minClusterZones} зон у кожному.

${table(
  ["Кластер", "Радіус пошуку, м", "Ділянок у пулі", "Зон у гарантії"],
  result.clusters.map((c) => [c.id, c.radiusM, c.poolSections, c.guaranteed]),
)}

## За tier

${table(["Tier", "Зон", "Довжина, км", "Ефективна довжина, км", "Місць", "Кандидатів"], tierRows)}

## Розподіл довжин зон

Мінімум ${fmt1(sortedLengths[0] ?? 0)} м · 25% ${fmt1(percentile(sortedLengths, 0.25))} м · медіана ${fmt1(percentile(sortedLengths, 0.5))} м · 75% ${fmt1(percentile(sortedLengths, 0.75))} м · максимум ${fmt1(sortedLengths[sortedLengths.length - 1] ?? 0)} м · середнє ${fmt1(sum(lengths) / Math.max(1, lengths.length))} м

${table(["Довжина, м", "Зон", ""], histogram)}

## Покриття міста

Відстань від кожної придатної ділянки дороги (всього ${result.pool.length}) до найближчої зони:
у межах 300 м — ${within(300)}, 500 м — ${within(500)}, 800 м — ${within(800)};
медіана ${Math.round(percentile(sortedPool, 0.5))} м, 95-й процентиль ${Math.round(percentile(sortedPool, 0.95))} м, максимум ${Math.round(sortedPool[sortedPool.length - 1] ?? 0)} м.

Карта покриття: [generated-sites-coverage.geojson](generated-sites-coverage.geojson) — відкрийте на <https://geojson.io> (перетягніть файл у вікно). Колір лінії: червоний — tier A, помаранчевий — B, синій — C.

### Місця з найбільшою відстанню до зони

${
  weakSpots.length === 0
    ? `Немає придатних ділянок далі ніж ${CONFIG.coverageGapM} м від зони.`
    : table(
        ["Координати (lat, lon)", "Відстань до зони, м", "Вулиця"],
        weakSpots.map((g) => [`${g.at[0]}, ${g.at[1]}`, Math.round(g.distanceM), g.label]),
      )
}

### Райони без придатних доріг (даних замало)

${
  roadGaps.length === 0
    ? "Усі точки сітки міста мають придатну вулицю в межах 500 м."
    : table(
        [
          "Приблизні координати (lat, lon)",
          "Відстань до найближчої придатної вулиці, м",
          "Примітка",
        ],
        roadGaps.map((g) => [`${g.at[0]}, ${g.at[1]}`, Math.round(g.distanceM), g.label]),
      )
}

## Примітки до даних

${notes.join("\n")}

## Відхилені дороги (primary/secondary/tertiary/residential у межах міста)

${table(["Причина", "км"], skippedRows)}

## Усі зони

${table(
  [
    "Код",
    "Назва",
    "Кластер",
    "Tier",
    "Довжина, м",
    "Ефект., м",
    "Місць",
    "Кандидатів",
    "Центр (lat, lon)",
  ],
  zones.map((z) => [
    z.code,
    z.name,
    z.cluster,
    z.tier,
    Math.round(z.lengthM),
    Math.round(z.effectiveLengthM),
    z.capacity,
    z.candidates,
    `${z.midLonLat[1].toFixed(5)}, ${z.midLonLat[0].toFixed(5)}`,
  ]),
)}
`;

  await mkdir(path.dirname(files.reportFile), { recursive: true });
  await writeFile(files.reportFile, md);

  // ---- coverage GeoJSON (simplestyle-spec, understood by geojson.io) ----
  const boundary = result.cityPolygons.flatMap((polygon) =>
    polygon.map((ring) => ({
      type: "Feature",
      properties: {
        title: "Межа Львова (OSM)",
        stroke: "#666666",
        "stroke-width": 2,
        "stroke-opacity": 0.8,
      },
      geometry: {
        type: "LineString",
        coordinates: ring.map((q) => {
          const [lon, lat] = projection.toLonLat(q);
          return [Number(lon.toFixed(5)), Number(lat.toFixed(5))];
        }),
      },
    })),
  );
  const coverage = [
    ...boundary,
    ...zones.map((z) => ({
      type: "Feature",
      properties: {
        title: `${z.code} · ${z.name} · tier ${z.tier} · ${z.capacity} місць`,
        stroke: TIER_COLORS[z.tier],
        "stroke-width": 5,
        "stroke-opacity": 1,
      },
      geometry: { type: "LineString", coordinates: z.line },
    })),
    ...result.clusters.map((c) => ({
      type: "Feature",
      properties: {
        title: `Центр кластера: ${c.title}`,
        "marker-color": "#222222",
        "marker-symbol": "star",
      },
      geometry: { type: "Point", coordinates: c.center.map((v) => Number(v.toFixed(5))) },
    })),
  ];
  await writeFile(
    files.coverageFile,
    `{"type":"FeatureCollection","features":[\n${coverage.map((f) => JSON.stringify(f)).join(",\n")}\n]}\n`,
  );

  // ---- console ----
  console.log(`\n=== Zones: ${zones.length} (target ${CONFIG.targetZones}) ===`);
  console.log(
    `length ${fmt1(totalLengthKm)} km, effective ${fmt1(totalEffKm)} km, capacity ${totalCapacity} cars, ~${totalCandidates} candidate points`,
  );
  console.log("\nBy cluster:    zones   A   B   C   km    capacity");
  for (const row of clusterRows) {
    console.log(`  ${String(row[0]).replace(/\*/g, "").padEnd(46)} ${row.slice(1).join("\t")}`);
  }
  console.log(
    `\nCoverage: nearest zone within 300 m for ${within(300)}, 500 m ${within(500)}, 800 m ${within(800)} of road sections; p95 ${Math.round(percentile(sortedPool, 0.95))} m`,
  );
  console.log(
    `Lengths: min ${fmt1(sortedLengths[0] ?? 0)}, median ${fmt1(percentile(sortedLengths, 0.5))}, max ${fmt1(sortedLengths[sortedLengths.length - 1] ?? 0)} m`,
  );
  for (const note of notes) console.log(note);
  console.log(`\nReport: ${files.reportFile}\nCoverage map: ${files.coverageFile}`);
}
