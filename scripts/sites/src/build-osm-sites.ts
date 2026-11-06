// Builds our OSM parking sites from data/osm/parking.raw.geojson.
//
//   pnpm sites:build
//
// OSM is a SUPPLEMENT to the official lots (data/real/*): objects closer than
// REAL_OVERLAP_RADIUS_M to an official lot are dropped; the rest are free parking (no tariff zone).
// Output (committed): data/osm/parking.sites.geojson, data/osm/parking.exclusions.geojson
// and the report docs/osm-parking-report.md.
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import {
  areaCapacity,
  parseParkingArea,
  parseStreetParking,
  resolveCapacity,
  resolveDisabledCapacity,
  streetCapacity,
  type AreaKind,
} from "@smart-parking/domain";
import { CONFIG } from "@smart-parking/zones/config";
import {
  dist,
  makeLine,
  pointAt,
  pointInPolygons,
  polygonsArea,
  Projection,
  subLine,
  type PolygonXY,
  type XY,
} from "@smart-parking/zones/geo";
import { readCityBoundary, readFeatures, type Position } from "@smart-parking/zones/osm";
import { buildChains, intervalsFor, RoadIndex, type ChainWay } from "@smart-parking/zones/roads";
import { dedupe, isNearReal, type Candidate, type RealGeometry } from "./osm-sites.js";
import {
  PARKING_EXCLUSIONS_FILE,
  PARKING_RAW_FILE,
  PARKING_REPORT_FILE,
  PARKING_SITES_FILE,
  REAL_SITES_FILE,
} from "./paths.js";

/** OSM objects closer than this to an official lot are dropped (the lot already covers them). */
const REAL_OVERLAP_RADIUS_M = 100;
/** Road classes whose parking:* tags become street sites (service roads are mostly private yards). */
const STREET_CLASSES = new Set([...CONFIG.zoneHighwayClasses, "unclassified", "living_street"]);
/** A street piece shorter than one parking slot is dropped. */
const MIN_STREET_EFFECTIVE_M = 5.5;

type Tags = Record<string, string | undefined>;
interface RawFeature {
  id: string;
  properties: Tags;
  geometry:
    | { type: "Point"; coordinates: Position }
    | { type: "LineString"; coordinates: Position[] }
    | { type: "MultiPolygon"; coordinates: Position[][][] }
    | { type: "Polygon"; coordinates: Position[][] };
}

// Stable order of the Lviv-centered projection used everywhere in the zone tools.
const projection = new Projection(24.0317, 49.8419);
const toXY = (p: Position): XY => projection.toXY(p);

const round6 = (p: Position): Position => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))];

/** Area ids from osmium: even = way (id / 2), odd = relation ((id - 1) / 2). */
function osmIdOf(id: string): string {
  if (id[0] !== "a") return id;
  const n = Number(id.slice(1));
  return n % 2 === 0 ? `w${n / 2}` : `r${(n - 1) / 2}`;
}

const stats = {
  rawAmenity: 0,
  rawStreet: 0,
  duplicateWayOfArea: 0,
  notPublic: 0,
  outsideCity: 0,
  duplicates: 0,
  nearOfficial: 0,
  tinyStreet: 0,
};

// ---- load -------------------------------------------------------------------------------

if (!existsSync(PARKING_RAW_FILE)) {
  throw new Error(
    "data/osm/parking.raw.geojson not found. Run `pnpm osrm:prepare`, `pnpm zones:extract` and `pnpm sites:extract` first.",
  );
}
const raw = (JSON.parse(await readFile(PARKING_RAW_FILE, "utf8")) as { features: RawFeature[] })
  .features;
const roadFeatures = await readFeatures();
const roads = new RoadIndex(roadFeatures, projection);
const cityPolygons: PolygonXY[] = (await readCityBoundary()).map((polygon) =>
  polygon.map((ring) => ring.map(toXY)),
);

// Official lots as lines/points (to drop overlapping OSM objects).
const official = JSON.parse(await readFile(REAL_SITES_FILE, "utf8")) as {
  features: { geometry: { type: string; coordinates: unknown } }[];
};
const real: RealGeometry = { lines: [], points: [] };
for (const f of official.features) {
  if (f.geometry.type === "Point") real.points.push(toXY(f.geometry.coordinates as Position));
  else if (f.geometry.type === "MultiLineString") {
    for (const line of f.geometry.coordinates as Position[][]) real.lines.push(line.map(toXY));
  }
}

// Names of nearby streets, for objects that have no name or address of their own.
const NAME_GRID_M = 60;
const namedPoints = new Map<string, { xy: XY; name: string }[]>();
for (const f of roadFeatures) {
  const name = f.tags["name:uk"] ?? f.tags["name"];
  if (!name || !f.tags["highway"] || f.geometry.type !== "LineString") continue;
  const line = makeLine(f.geometry.coordinates.map(toXY));
  for (let d = 0; d <= line.length; d += 30) {
    const xy = pointAt(line, d);
    const cell = `${Math.floor(xy[0] / NAME_GRID_M)},${Math.floor(xy[1] / NAME_GRID_M)}`;
    namedPoints.set(cell, [...(namedPoints.get(cell) ?? []), { xy, name }]);
  }
}
function nearestStreetName(p: XY, maxM = 80): string | null {
  const cx = Math.floor(p[0] / NAME_GRID_M);
  const cy = Math.floor(p[1] / NAME_GRID_M);
  let best: { d: number; name: string } | null = null;
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (const item of namedPoints.get(`${x},${y}`) ?? []) {
        const d = dist(p, item.xy);
        if (d <= maxM && (!best || d < best.d)) best = { d, name: item.name };
      }
    }
  }
  return best?.name ?? null;
}

// ---- helpers ----------------------------------------------------------------------------

/** Evenly spaced points along a line, always including both ends. */
function lineSamples(pts: XY[]): XY[] {
  const line = makeLine(pts);
  const out: XY[] = [];
  for (let d = 0; d < line.length; d += 25) out.push(pointAt(line, d));
  out.push(pointAt(line, line.length));
  return out;
}

function polygonSamples(polygons: PolygonXY[]): XY[] {
  const ring = polygons.flatMap((p) => p[0]!);
  const step = Math.max(1, Math.floor(ring.length / 24));
  const out = ring.filter((_, i) => i % step === 0);
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  out.push([cx, cy]);
  return out;
}

function addressOf(tags: Tags, near: XY): string | null {
  const street = tags["addr:street"];
  if (street) return tags["addr:housenumber"] ? `${street}, ${tags["addr:housenumber"]}` : street;
  return nearestStreetName(near);
}

// ---- site model -------------------------------------------------------------------------

interface Site {
  code: string;
  osmId: string;
  name: string;
  address: string | null;
  kind: AreaKind;
  capacity: number;
  capacityQuality: "tagged" | "estimated";
  capacityDisabled: number;
  disabledSource: "osm" | "modelled";
  fee: boolean | null;
  orientation: string | null;
  sides: number | null;
  lengthM: number | null;
  effectiveM: number | null;
  areaM2: number | null;
  geometry: { type: string; coordinates: unknown };
  candidate: Candidate;
  exclusions: { reasons: string[]; line: Position[] }[];
}

const sites: Site[] = [];

// ---- 1. parking mapped as objects (amenity=parking) --------------------------------------

const areaWayIds = new Set(
  raw
    .filter((f) => f.id[0] === "a" && f.properties["amenity"] === "parking")
    .map((f) => osmIdOf(f.id)),
);

for (const f of raw) {
  const tags = f.properties;
  if (tags["amenity"] !== "parking") continue;
  const isClosedWay =
    f.geometry.type === "LineString" &&
    f.geometry.coordinates.length > 3 &&
    keyEq(f.geometry.coordinates[0]!, f.geometry.coordinates[f.geometry.coordinates.length - 1]!);
  // osmium exports a closed way both as a line and as an area; keep the area.
  if (f.id[0] === "w" && isClosedWay && areaWayIds.has(f.id)) {
    stats.duplicateWayOfArea++;
    continue;
  }
  stats.rawAmenity++;

  const area = parseParkingArea(tags);
  if (!area) continue;
  if (!area.isPublic) {
    stats.notPublic++;
    continue;
  }
  const osmId = osmIdOf(f.id);
  const g = f.geometry;

  let polygons: PolygonXY[] | undefined;
  let line: XY[] | undefined;
  let point: XY | undefined;
  let samples: XY[];
  if (g.type === "MultiPolygon" || g.type === "Polygon") {
    const raw = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
    polygons = raw.map((poly) => poly.map((ring) => ring.map(toXY)));
    samples = polygonSamples(polygons);
  } else if (g.type === "LineString") {
    line = g.coordinates.map(toXY);
    samples = lineSamples(line);
  } else {
    point = toXY(g.coordinates);
    samples = [point];
  }

  const middle = samples[Math.floor(samples.length / 2)]!;
  if (!pointInPolygons(middle, cityPolygons)) {
    stats.outsideCity++;
    continue;
  }

  const areaM2 = polygons ? polygonsArea(polygons) : null;
  const lengthM = line ? makeLine(line).length : null;
  const estimate = polygons
    ? areaCapacity(areaM2!)
    : line
      ? streetCapacity(lengthM!, 1)
      : areaCapacity(0);
  const cap = resolveCapacity(area.capacity, estimate);
  const disabled = resolveDisabledCapacity(cap.capacity, area.capacityDisabled);
  const address = addressOf(tags, middle);
  const kind: AreaKind = point ? "point" : area.kind;

  sites.push({
    code: `osm:${osmId}`,
    osmId,
    name: tags["name:uk"] ?? tags["name"] ?? (address ? `Паркінг, ${address}` : `Паркінг ${osmId}`),
    address,
    kind,
    capacity: cap.capacity,
    capacityQuality: cap.quality,
    capacityDisabled: disabled.capacityDisabled,
    disabledSource: disabled.source,
    fee: area.fee,
    orientation: null,
    sides: null,
    lengthM,
    effectiveM: null,
    areaM2,
    geometry: g,
    candidate: {
      id: osmId,
      priority: (area.capacity ? 1e6 : 0) + Math.min(areaM2 ?? lengthM ?? 0, 1e5),
      polygons,
      line,
      point,
      curbside: area.kind === "street",
      samples,
    },
    exclusions: [],
  });
}

function keyEq(a: Position, b: Position): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

// ---- 2. street parking from parking:* tags on roads --------------------------------------

const streetTags = new Map<
  string,
  { tags: Tags; parking: NonNullable<ReturnType<typeof parseStreetParking>> }
>();
const chainWays: ChainWay[] = [];
for (const f of raw) {
  const tags = f.properties;
  if (f.geometry.type !== "LineString" || tags["amenity"] === "parking") continue;
  const highway = tags["highway"];
  if (!highway || !STREET_CLASSES.has(highway)) continue;
  const parking = parseStreetParking(tags);
  if (!parking) continue;
  if (["no", "private"].includes(tags["access"] ?? "")) continue;
  if (tags["tunnel"] && tags["tunnel"] !== "no") continue;
  stats.rawStreet++;

  const name = tags["name:uk"] ?? tags["name"] ?? "";
  // Ways with a tagged capacity or without a name stay separate; others merge along the street.
  const group =
    parking.capacity !== null || name === ""
      ? f.id
      : `${name}|${parking.sides.join("+")}|${parking.orientation ?? ""}|${parking.fee ?? ""}`;
  streetTags.set(f.id, { tags, parking });
  chainWays.push({ id: f.id, name, highway, group, ll: f.geometry.coordinates });
}

for (const chain of buildChains(chainWays)) {
  const info = streetTags.get(chain.id)!;
  const xy = chain.ll.map(toXY);
  const line = makeLine(xy);
  const samples = lineSamples(xy);
  const middle = samples[Math.floor(samples.length / 2)]!;
  if (!pointInPolygons(middle, cityPolygons)) {
    stats.outsideCity++;
    continue;
  }

  const events = roads.computeEvents(chain.ll, line);
  const intervals = intervalsFor(events, 0, line.length);
  const effectiveM = line.length - intervals.reduce((s, i) => s + (i.to - i.from), 0);
  if (effectiveM < MIN_STREET_EFFECTIVE_M) {
    stats.tinyStreet++;
    continue;
  }

  const cap = resolveCapacity(
    info.parking.capacity,
    streetCapacity(effectiveM, info.parking.sides.length),
  );
  const disabled = resolveDisabledCapacity(cap.capacity, null);
  const osmId = chain.id;
  const name = chain.name || nearestStreetName(middle) || `Вулиця ${osmId}`;
  sites.push({
    code: `osm:${osmId}`,
    osmId,
    name,
    address: name,
    kind: "street",
    capacity: cap.capacity,
    capacityQuality: cap.quality,
    capacityDisabled: disabled.capacityDisabled,
    disabledSource: disabled.source,
    fee: info.parking.fee,
    orientation: info.parking.orientation,
    sides: info.parking.sides.length,
    lengthM: line.length,
    effectiveM,
    areaM2: null,
    geometry: { type: "LineString", coordinates: chain.ll },
    candidate: {
      id: osmId,
      priority: (info.parking.capacity ? 1e6 : 0) + Math.min(line.length, 1e5),
      line: xy,
      streetWay: true,
      samples,
    },
    exclusions: intervals
      .filter((i) => i.to - i.from >= 0.5)
      .map((i) => ({
        reasons: [...i.reasons].sort(),
        line: subLine(line, i.from, i.to).map((q) => round6(projection.toLonLat(q))),
      })),
  });
}

// ---- 3. duplicates and overlap with the official lots ------------------------------------

const { kept, dropped } = dedupe(sites.map((s) => s.candidate));
stats.duplicates = dropped.length;
const keptIds = new Set(kept.map((c) => c.id));

const finalSites = sites
  .filter((s) => keptIds.has(s.candidate.id))
  .filter((s) => {
    if (isNearReal(s.candidate.samples, real, REAL_OVERLAP_RADIUS_M)) {
      stats.nearOfficial++;
      return false;
    }
    return true;
  })
  .sort((a, b) => a.code.localeCompare(b.code));

// ---- 4. write ---------------------------------------------------------------------------

function roundGeometry(g: { type: string; coordinates: unknown }): {
  type: string;
  coordinates: unknown;
} {
  const walk = (c: unknown): unknown =>
    Array.isArray(c) && typeof c[0] === "number"
      ? round6(c as Position)
      : (c as unknown[]).map(walk);
  return { type: g.type, coordinates: walk(g.coordinates) };
}

const features = finalSites.map((s) => ({
  type: "Feature",
  properties: {
    code: s.code,
    source: "osm",
    osm_id: s.osmId,
    name: s.name,
    address: s.address,
    kind: s.kind,
    zone: null,
    capacity: s.capacity,
    capacity_disabled: s.capacityDisabled,
    source_disabled: s.disabledSource,
    quality: s.capacityQuality,
    fee: s.fee,
    orientation: s.orientation,
    sides: s.sides,
    length_m: s.lengthM === null ? null : Number(s.lengthM.toFixed(1)),
    effective_length_m: s.effectiveM === null ? null : Number(s.effectiveM.toFixed(1)),
    area_m2: s.areaM2 === null ? null : Math.round(s.areaM2),
    is_demo: false,
  },
  geometry: roundGeometry(s.geometry),
}));
const exclusions = finalSites.flatMap((s) =>
  s.exclusions.map((x) => ({
    type: "Feature",
    properties: { site_code: s.code, reason: x.reasons.join("+") },
    geometry: { type: "LineString", coordinates: x.line },
  })),
);

const collection = (items: unknown[]): string =>
  `{"type":"FeatureCollection","features":[\n${items.map((f) => JSON.stringify(f)).join(",\n")}\n]}\n`;
await writeFile(PARKING_SITES_FILE, collection(features));
await writeFile(PARKING_EXCLUSIONS_FILE, collection(exclusions));

// ---- 5. report --------------------------------------------------------------------------

const sum = (items: Site[], pick: (s: Site) => number): number =>
  items.reduce((total, s) => total + pick(s), 0);
const byKind = new Map<string, Site[]>();
for (const s of finalSites) byKind.set(s.kind, [...(byKind.get(s.kind) ?? []), s]);
const tagged = finalSites.filter((s) => s.capacityQuality === "tagged");
const disabledTagged = finalSites.filter((s) => s.disabledSource === "osm");

const lines = [
  "# Звіт: OSM-доповнення до офіційних майданчиків",
  "",
  "© OpenStreetMap contributors (ODbL). Файл генерується командою `pnpm sites:build`.",
  "",
  `Витягнуто з OSM: ${stats.rawAmenity} об'єктів amenity=parking і ${stats.rawStreet} вуличних ділянок з parking:*.`,
  "",
  "| Відсіяно | Кількість |",
  "| --- | --- |",
  `| приватні / лише для клієнтів / гаражні бокси | ${stats.notPublic} |`,
  `| поза межею Львова | ${stats.outsideCity} |`,
  `| замкнена лінія, що вже є полігоном (технічний дубль osmium) | ${stats.duplicateWayOfArea} |`,
  `| дублікати: перекриття об'єктів, паркування вздовж бордюру двічі | ${stats.duplicates} |`,
  `| ближче ${REAL_OVERLAP_RADIUS_M} м до офіційних майданчиків | ${stats.nearOfficial} |`,
  `| дуже короткі вуличні ділянки (< ${MIN_STREET_EFFECTIVE_M} м ефективної довжини) | ${stats.tinyStreet} |`,
  "",
  `Лишилось майданчиків: **${finalSites.length}**, місць: **${sum(finalSites, (s) => s.capacity)}**.`,
  `З тегом capacity (кількість з OSM): ${tagged.length}; оцінено нами: ${finalSites.length - tagged.length}.`,
  `Місця для людей з інвалідністю: з тегу OSM — ${disabledTagged.length} майданчиків, змодельовано (12%) — ${finalSites.length - disabledTagged.length}.`,
  "",
  "| Тип | Майданчиків | Місць |",
  "| --- | --- | --- |",
  ...[...byKind].sort().map(([k, v]) => `| ${k} | ${v.length} | ${sum(v, (s) => s.capacity)} |`),
  "",
  "Усі ці майданчики — **безкоштовні** (поза тарифними зонами), бо OSM не містить тарифів.",
  "",
  "Обмеження: в OSM теги доступу заповнені не всюди, тож частина майданчиків може бути дворовими парковками;",
  "місткість полігонів без тегу capacity оцінена за площею (площа / 25 м²) і може бути завищена.",
  "",
];
await writeFile(PARKING_REPORT_FILE, lines.join("\n"));
console.log(lines.join("\n"));
console.log(
  `Wrote ${PARKING_SITES_FILE} (${features.length} sites), ${exclusions.length} exclusions`,
);
