// Builds data/real/sites.real.geojson and data/real/zones.json from the committed snapshot.
// Works offline: it only reads data/real/lots.snapshot.json.
//
//   pnpm sites:import-real
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { importCatalog, type RealSiteFeature } from "./real.js";
import { REAL_SITES_FILE, REAL_ZONES_FILE, REPO_ROOT, SNAPSHOT_FILE } from "./paths.js";

const raw = JSON.parse(await readFile(SNAPSHOT_FILE, "utf8")) as {
  _snapshot?: { fetchedAt: string; sourceUrl: string };
};
const { zones, features, anomalies } = importCatalog(raw);

await mkdir(path.dirname(REAL_SITES_FILE), { recursive: true });
await writeFile(
  REAL_SITES_FILE,
  `{"type":"FeatureCollection","features":[\n${features.map((f) => JSON.stringify(f)).join(",\n")}\n]}\n`,
);
await writeFile(
  REAL_ZONES_FILE,
  `${JSON.stringify({ source: raw._snapshot?.sourceUrl, fetchedAt: raw._snapshot?.fetchedAt, zones }, null, 1)}\n`,
);

// ---- report ----
const sum = (items: RealSiteFeature[], pick: (f: RealSiteFeature) => number): number =>
  items.reduce((total, f) => total + pick(f), 0);
const byZone = zones.map((zone) => {
  const items = features.filter((f) => f.properties.zone === zone.code);
  return {
    zone: zone.code,
    name: zone.name,
    price: zone.priceUahPerHour,
    sites: items.length,
    places: sum(items, (f) => f.properties.capacity),
    disabled: sum(items, (f) => f.properties.capacity_disabled),
    ev: sum(items, (f) => f.properties.ev_places),
  };
});
const withLines = features.filter((f) => f.geometry.type === "MultiLineString").length;

const lines: string[] = [
  "# Звіт імпорту офіційних майданчиків",
  "",
  `Джерело: ${raw._snapshot?.sourceUrl ?? "?"}, знімок від ${raw._snapshot?.fetchedAt ?? "?"}.`,
  "© ЛКП «Львівавтодор», parking.lviv.ua. Файл генерується командою `pnpm sites:import-real`.",
  "",
  `Майданчиків: **${features.length}**, місць: **${sum(features, (f) => f.properties.capacity)}**, `,
  `для людей з інвалідністю: **${sum(features, (f) => f.properties.capacity_disabled)}**, `,
  `місць для EV: **${sum(features, (f) => f.properties.ev_places)}**. `,
  `З лініями: ${withLines}, лише точка: ${features.length - withLines}.`,
  "",
  "| Зона | Назва | Грн/год | Майданчиків | Місць | Для людей з інвалідністю | EV |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  ...byZone.map(
    (z) =>
      `| ${z.zone} | ${z.name} | ${z.price} | ${z.sites} | ${z.places} | ${z.disabled} | ${z.ev} |`,
  ),
  "",
  "## Аномалії",
  "",
  ...(anomalies.length ? anomalies.map((a) => `- ${a}`) : ["Не виявлено."]),
  "",
];
const reportFile = path.join(REPO_ROOT, "docs/real-sites-report.md");
await writeFile(reportFile, lines.join("\n"));

console.log(lines.join("\n"));
console.log(`\nWrote ${REAL_SITES_FILE}\n      ${REAL_ZONES_FILE}\n      ${reportFile}`);
