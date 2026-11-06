// Generates demo parking zones for the whole city from OpenStreetMap roads.
//
//   pnpm zones:generate
//
// Steps:
//   1. read roads, crossings and the Lviv boundary (prepared by `pnpm zones:extract`);
//   2. keep named streets that cars may park on, merge OSM ways of one street into chains;
//   3. cut every chain into candidate sections (80-250 m, >= 30 m apart) and compute their
//      exclusions (crossings, junctions, driveways);
//   4. choose zones: first the guaranteed minimum for each demo cluster, then spread the rest
//      evenly over the city (farthest-point sampling);
//   5. write data/zones.geojson, data/zone_exclusions.geojson and the report.
//
// Deterministic: the same OSM extract and CONFIG always give the same result.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { candidateCount, computeCapacity } from "@smart-parking/domain";
import { resolveClusters } from "./clusters.js";
import { CONFIG, type ClusterId, type Tier, type ZoneCluster } from "./config.js";
import {
  dist,
  distToPolyline,
  distToSegment,
  hashString,
  makeLine,
  makeRng,
  pointAt,
  pointInPolygons,
  polygonsArea,
  Projection,
  subLine,
  type Line,
  type PolygonXY,
  type XY,
} from "./geo.js";
import { readCityBoundary, readFeatures, type OsmFeature, type Position } from "./osm.js";
import { COVERAGE_FILE, EXCLUSIONS_FILE, REPORT_FILE, ZONES_FILE } from "./paths.js";
import { writeReports } from "./report.js";
import type { ClusterInfo, GeneratedZone, GenerationResult } from "./types.js";

type EventKind = "crossing" | "junction" | "driveway";
interface RoadEvent {
  d: number;
  kind: EventKind;
}
interface Interval {
  from: number;
  to: number;
  reasons: Set<EventKind>;
}
interface Way {
  id: string;
  name: string;
  highway: string;
  ll: Position[];
}
interface Chain {
  id: string;
  name: string;
  highway: string;
  line: Line;
  events: RoadEvent[];
}
interface Section {
  chain: Chain;
  a: number;
  b: number;
  mid: XY;
  effectiveM: number;
  intervals: Interval[];
}

const keyOf = (p: Position): string => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
const BUFFER: Record<EventKind, number> = {
  crossing: CONFIG.crossingBufferM,
  junction: CONFIG.junctionBufferM,
  driveway: CONFIG.drivewayBufferM,
};

// ---- 1. load data ------------------------------------------------------------------------

const features = await readFeatures();
const found = resolveClusters(features);
const centerCluster = found.find((c) => c.id === "center");
if (!centerCluster) throw new Error("Cluster 'center' not found in OSM data.");

const projection = new Projection(centerCluster.center[0], centerCluster.center[1]);
const centerXY = projection.toXY(centerCluster.center);
const cityPolygons: PolygonXY[] = (await readCityBoundary()).map((polygon) =>
  polygon.map((ring) => ring.map((p) => projection.toXY(p))),
);

function lengthOf(ll: Position[]): number {
  const xy = ll.map((p) => projection.toXY(p));
  let total = 0;
  for (let i = 1; i < xy.length; i++) total += dist(xy[i - 1]!, xy[i]!);
  return total;
}

const zoneClasses = new Set<string>(CONFIG.zoneHighwayClasses);
const junctionClasses = new Set<string>(CONFIG.junctionHighwayClasses);
const drivewayClasses = new Set<string>(CONFIG.drivewayHighwayClasses);

/** Incident edges per vertex over all drivable roads; >= 3 means a junction. */
const degree = new Map<string, number>();
const serviceKeys = new Set<string>();
const crossingKeys = new Set<string>();
const crossingPoints: XY[] = [];
const eligibleWays: Way[] = [];
const skippedKm: Record<string, number> = {};
let eligibleKm = 0;

function skip(reason: string, meters: number): void {
  skippedKm[reason] = (skippedKm[reason] ?? 0) + meters / 1000;
}

function parkingForbidden(tags: Record<string, string>): boolean {
  const noParking = new Set(["no_parking", "no_stopping"]);
  return (
    tags["parking:both"] === "no" ||
    tags["parking:lane"] === "no" ||
    tags["parking:lane:both"] === "no" ||
    (tags["parking:left"] === "no" && tags["parking:right"] === "no") ||
    (tags["parking:lane:left"] === "no" && tags["parking:lane:right"] === "no") ||
    noParking.has(tags["parking:condition:both"] ?? "")
  );
}

function accessRestricted(tags: Record<string, string>): boolean {
  const closed = new Set(["no", "private"]);
  return (
    closed.has(tags["access"] ?? "") ||
    closed.has(tags["motor_vehicle"] ?? "") ||
    closed.has(tags["vehicle"] ?? "")
  );
}

for (const f of features) {
  const highway = f.tags["highway"];
  if (!highway) continue;

  if (f.geometry.type === "Point") {
    if (highway === "crossing") {
      crossingKeys.add(keyOf(f.geometry.coordinates));
      crossingPoints.push(projection.toXY(f.geometry.coordinates));
    }
    continue;
  }
  if (f.geometry.type !== "LineString") continue;
  const ll = f.geometry.coordinates;

  if (junctionClasses.has(highway)) {
    ll.forEach((p, i) => {
      const k = keyOf(p);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i === ll.length - 1 ? 1 : 2));
    });
  }
  if (drivewayClasses.has(highway)) ll.forEach((p) => serviceKeys.add(keyOf(p)));

  if (!zoneClasses.has(highway)) continue;

  // This road class may host a zone. Decide whether this particular way does.
  const length = lengthOf(ll);
  const mid = projection.toXY(ll[Math.floor(ll.length / 2)]!);
  const name = f.tags["name:uk"] ?? f.tags["name"] ?? "";
  if (!pointInPolygons(mid, cityPolygons)) continue; // outside the city: not counted at all
  eligibleKm += length / 1000;
  if (f.tags["area"] === "yes" || ["roundabout", "circular"].includes(f.tags["junction"] ?? "")) {
    skip("roundabout or area", length);
  } else if (f.tags["tunnel"] && f.tags["tunnel"] !== "no") {
    skip("tunnel", length);
  } else if (f.tags["bridge"] && f.tags["bridge"] !== "no") {
    skip("bridge", length);
  } else if (accessRestricted(f.tags)) {
    skip("access no/private", length);
  } else if (parkingForbidden(f.tags)) {
    skip("parking:*=no", length);
  } else if (name === "") {
    skip("unnamed street", length);
  } else {
    eligibleWays.push({ id: f.id, name, highway, ll });
  }
}

// ---- 2. merge ways of one street into chains ----------------------------------------------

function wayOrder(a: Way, b: Way): number {
  return Number(a.id.slice(1)) - Number(b.id.slice(1));
}

function buildChains(ways: Way[]): { id: string; name: string; highway: string; ll: Position[] }[] {
  const byName = new Map<string, Way[]>();
  for (const w of [...ways].sort(wayOrder)) byName.set(w.name, [...(byName.get(w.name) ?? []), w]);

  const chains: { id: string; name: string; highway: string; ll: Position[] }[] = [];
  for (const [name, group] of [...byName].sort((a, b) => a[0].localeCompare(b[0], "uk"))) {
    type End = { way: number; end: 0 | 1 };
    const endpoints = new Map<string, End[]>();
    group.forEach((w, i) => {
      for (const end of [0, 1] as const) {
        const k = keyOf(end === 0 ? w.ll[0]! : w.ll[w.ll.length - 1]!);
        endpoints.set(k, [...(endpoints.get(k) ?? []), { way: i, end }]);
      }
    });

    const used = new Array<boolean>(group.length).fill(false);
    group.forEach((first, i) => {
      if (used[i]) return;
      used[i] = true;
      let ll = [...first.ll];
      let tail: End = { way: i, end: 1 };
      let head: End = { way: i, end: 0 };

      // Join at a vertex only where exactly two way-ends of this street meet.
      for (;;) {
        const list = endpoints.get(keyOf(ll[ll.length - 1]!)) ?? [];
        const other = list.find((e) => !(e.way === tail.way && e.end === tail.end));
        if (list.length !== 2 || !other || used[other.way]) break;
        const next = group[other.way]!.ll;
        used[other.way] = true;
        ll = ll.concat((other.end === 0 ? next : [...next].reverse()).slice(1));
        tail = { way: other.way, end: other.end === 0 ? 1 : 0 };
      }
      for (;;) {
        const list = endpoints.get(keyOf(ll[0]!)) ?? [];
        const other = list.find((e) => !(e.way === head.way && e.end === head.end));
        if (list.length !== 2 || !other || used[other.way]) break;
        const prev = group[other.way]!.ll;
        used[other.way] = true;
        ll = (other.end === 1 ? prev : [...prev].reverse()).slice(0, -1).concat(ll);
        head = { way: other.way, end: other.end === 1 ? 0 : 1 };
      }
      chains.push({ id: first.id, name, highway: first.highway, ll });
    });
  }
  return chains;
}

// Spatial index of crossing nodes, so crossings that are not road vertices can still be attached.
const GRID_M = 25;
const crossingGrid = new Map<string, XY[]>();
for (const p of crossingPoints) {
  const k = `${Math.floor(p[0] / GRID_M)},${Math.floor(p[1] / GRID_M)}`;
  crossingGrid.set(k, [...(crossingGrid.get(k) ?? []), p]);
}

function computeEvents(ll: Position[], line: Line): RoadEvent[] {
  const events: RoadEvent[] = [];
  const last = ll.length - 1;
  ll.forEach((p, i) => {
    const k = keyOf(p);
    const deg = degree.get(k) ?? 0;
    // Inside a chain 3+ incident edges is a junction; at a chain end 2+ means it meets another road.
    if (i === 0 || i === last ? deg >= 2 : deg >= 3)
      events.push({ d: line.cum[i]!, kind: "junction" });
    if (serviceKeys.has(k)) events.push({ d: line.cum[i]!, kind: "driveway" });
    if (crossingKeys.has(k)) events.push({ d: line.cum[i]!, kind: "crossing" });
  });
  // Crossing nodes lying next to the road but not part of it.
  for (let i = 1; i < line.pts.length; i++) {
    const a = line.pts[i - 1]!;
    const b = line.pts[i]!;
    const margin = CONFIG.crossingSnapM + GRID_M;
    const x0 = Math.floor((Math.min(a[0], b[0]) - margin) / GRID_M);
    const x1 = Math.floor((Math.max(a[0], b[0]) + margin) / GRID_M);
    const y0 = Math.floor((Math.min(a[1], b[1]) - margin) / GRID_M);
    const y1 = Math.floor((Math.max(a[1], b[1]) + margin) / GRID_M);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        for (const p of crossingGrid.get(`${cx},${cy}`) ?? []) {
          const hit = distToSegment(p, a, b);
          if (hit.dist > CONFIG.crossingSnapM) continue;
          const d = line.cum[i - 1]! + hit.t * (line.cum[i]! - line.cum[i - 1]!);
          if (!events.some((e) => e.kind === "crossing" && Math.abs(e.d - d) < 1)) {
            events.push({ d, kind: "crossing" });
          }
        }
      }
    }
  }
  return events;
}

/** Excluded stretches of [a, b], merged where they touch or overlap. */
function intervalsFor(events: RoadEvent[], a: number, b: number): Interval[] {
  const raw: Interval[] = [];
  for (const e of events) {
    const from = Math.max(a, e.d - BUFFER[e.kind]);
    const to = Math.min(b, e.d + BUFFER[e.kind]);
    if (to > from) raw.push({ from, to, reasons: new Set([e.kind]) });
  }
  raw.sort((x, y) => x.from - y.from);
  const merged: Interval[] = [];
  for (const r of raw) {
    const prev = merged[merged.length - 1];
    if (prev && r.from <= prev.to) {
      prev.to = Math.max(prev.to, r.to);
      r.reasons.forEach((reason) => prev.reasons.add(reason));
    } else {
      merged.push({ from: r.from, to: r.to, reasons: new Set(r.reasons) });
    }
  }
  return merged;
}

const chains: Chain[] = buildChains(eligibleWays).map((c) => {
  const line = makeLine(c.ll.map((p) => projection.toXY(p)));
  return { id: c.id, name: c.name, highway: c.highway, line, events: computeEvents(c.ll, line) };
});

// ---- 3. cut chains into candidate sections ------------------------------------------------

const pool: Section[] = [];
for (const chain of chains) {
  const rng = makeRng(hashString(`${CONFIG.seed}:${chain.id}`));
  const { min, max } = CONFIG.zoneLengthM;
  let pos = rng() * CONFIG.minGapOnStreetM;
  while (pos + min <= chain.line.length) {
    const b = Math.min(pos + min + rng() * (max - min), chain.line.length);
    if (b - pos >= min) {
      const mid = pointAt(chain.line, (pos + b) / 2);
      const intervals = intervalsFor(chain.events, pos, b);
      const effectiveM = b - pos - intervals.reduce((s, i) => s + (i.to - i.from), 0);
      if (effectiveM >= CONFIG.minEffectiveLengthM && pointInPolygons(mid, cityPolygons)) {
        pool.push({ chain, a: pos, b, mid, effectiveM, intervals });
      }
    }
    pos = b + CONFIG.minGapOnStreetM;
  }
}
console.log(
  `Eligible: ${eligibleKm.toFixed(0)} km of roads -> ${chains.length} street chains -> ${pool.length} candidate sections.`,
);

// ---- 4. choose zones ----------------------------------------------------------------------

const CLUSTER_ORDER: ClusterId[] = ["center", "drahomanova", "chervonoi-kalyny"];

function polylinesOf(objects: OsmFeature[]): XY[][] {
  return objects.flatMap((f) => {
    const g = f.geometry;
    if (g.type === "LineString") return [g.coordinates.map((p) => projection.toXY(p))];
    if (g.type === "Polygon") return g.coordinates.map((r) => r.map((p) => projection.toXY(p)));
    return [];
  });
}

/** Distance from every pool section to each cluster (to its center, or to its defining streets). */
const clusterDistance = new Map<ClusterId, Float64Array>();
for (const cluster of found) {
  const centerPoint = projection.toXY(cluster.center);
  const lines = cluster.id === "center" ? [] : polylinesOf(cluster.objects);
  clusterDistance.set(
    cluster.id,
    Float64Array.from(
      pool.map((s) =>
        cluster.id === "center"
          ? dist(s.mid, centerPoint)
          : Math.min(...lines.map((l) => distToPolyline(s.mid, l))),
      ),
    ),
  );
}

const clusterInfo: ClusterInfo[] = [];
const memberRadius = new Map<ClusterId, number>();
const needPool = Math.ceil(CONFIG.minClusterZones * CONFIG.clusterPoolFactor);
for (const id of CLUSTER_ORDER) {
  const cluster = found.find((c) => c.id === id);
  if (!cluster) throw new Error(`Cluster '${id}' not found in OSM data.`);
  const distances = clusterDistance.get(id)!;
  const { startM, stepM, maxM } = CONFIG.clusterRadii[id];
  let radius: number = startM;
  const earlier = CLUSTER_ORDER.slice(0, CLUSTER_ORDER.indexOf(id));
  // A section inside an earlier cluster belongs to that cluster, so it does not count here.
  const count = (r: number): number =>
    distances.reduce(
      (n, d, i) => n + (d <= r && !earlier.some((prev) => isMember(prev, i)) ? 1 : 0),
      0,
    );
  while (count(radius) < needPool && radius < maxM) radius += stepM;
  memberRadius.set(id, radius);
  clusterInfo.push({
    id,
    title: cluster.title,
    center: cluster.center,
    radiusM: radius,
    startRadiusM: startM,
    poolSections: count(radius),
    guaranteed: 0,
    shortage: 0,
  });
}

/** Sections within the (final) radius of a cluster. Earlier clusters win overlaps. */
function isMember(id: ClusterId, i: number): boolean {
  return clusterDistance.get(id)![i]! <= (memberRadius.get(id) ?? -1);
}

function isOwnedBy(id: ClusterId, i: number): boolean {
  return (
    isMember(id, i) &&
    !CLUSTER_ORDER.slice(0, CLUSTER_ORDER.indexOf(id)).some((p) => isMember(p, i))
  );
}

const selected: number[] = [];
const isSelected = new Array<boolean>(pool.length).fill(false);
const rejected = new Array<boolean>(pool.length).fill(false);
const nearestSelected = new Float64Array(pool.length).fill(Infinity);
const selectedByName = new Map<string, number[]>();
const sampleCache = new Map<number, XY[]>();

function samples(i: number): XY[] {
  let cached = sampleCache.get(i);
  if (!cached) {
    const s = pool[i]!;
    cached = [];
    for (let d = s.a; d < s.b; d += 10) cached.push(pointAt(s.chain.line, d));
    cached.push(pointAt(s.chain.line, s.b));
    sampleCache.set(i, cached);
  }
  return cached;
}

/** True if choosing section i would put two zones of the same street closer than the minimum gap. */
function violatesGap(i: number): boolean {
  const s = pool[i]!;
  for (const j of selectedByName.get(s.chain.name) ?? []) {
    if (dist(s.mid, pool[j]!.mid) > 700) continue;
    for (const p of samples(i)) {
      for (const q of samples(j)) {
        if (dist(p, q) < CONFIG.minGapOnStreetM - 1) return true;
      }
    }
  }
  return false;
}

function select(i: number): void {
  isSelected[i] = true;
  selected.push(i);
  selectedByName.set(pool[i]!.chain.name, [...(selectedByName.get(pool[i]!.chain.name) ?? []), i]);
  const m = pool[i]!.mid;
  for (let j = 0; j < pool.length; j++) {
    const d = dist(m, pool[j]!.mid);
    if (d < nearestSelected[j]!) nearestSelected[j] = d;
  }
}

/** Farthest-point sampling: the allowed section that is farthest from everything chosen so far. */
function pickFarthest(allowed: (i: number) => boolean, anchor: XY): number {
  for (;;) {
    let best = -1;
    let bestScore = -1;
    for (let i = 0; i < pool.length; i++) {
      if (isSelected[i] || rejected[i] || !allowed(i)) continue;
      // With nothing chosen yet, start from the section closest to the anchor.
      const score = selected.length === 0 ? -dist(pool[i]!.mid, anchor) + 1e9 : nearestSelected[i]!;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) return -1;
    if (violatesGap(best)) {
      rejected[best] = true;
      continue;
    }
    return best;
  }
}

// Phase A: guarantee the minimum for every demo cluster.
for (const info of clusterInfo) {
  const have = selected.filter((i) => isOwnedBy(info.id, i)).length;
  const anchor = projection.toXY(info.center);
  for (let k = have; k < CONFIG.minClusterZones; k++) {
    const i = pickFarthest((j) => isOwnedBy(info.id, j), anchor);
    if (i < 0) {
      info.shortage = CONFIG.minClusterZones - k;
      break;
    }
    select(i);
    info.guaranteed++;
  }
}
// Phase B: spread the rest over the whole city.
while (selected.length < CONFIG.targetZones) {
  const i = pickFarthest(() => true, centerXY);
  if (i < 0) break;
  select(i);
}
const shortage = Math.max(0, CONFIG.targetZones - selected.length);

// ---- 5. build zones and write files ---------------------------------------------------------

const round6 = (p: Position): Position => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))];
const toLL = (pts: XY[]): Position[] => pts.map((q) => round6(projection.toLonLat(q)));

function clusterOf(i: number): ZoneCluster {
  return CLUSTER_ORDER.find((id) => isMember(id, i)) ?? "city";
}
function tierOf(mid: XY): Tier {
  const d = dist(mid, centerXY);
  return d <= CONFIG.tiers.aMaxM ? "A" : d <= CONFIG.tiers.bMaxM ? "B" : "C";
}

// Stable order -> stable codes: by cluster, then north to south, then west to east.
const clusterRank = (c: ZoneCluster): number => (c === "city" ? 99 : CLUSTER_ORDER.indexOf(c));
const ordered = [...selected].sort((x, y) => {
  const cx = clusterRank(clusterOf(x));
  const cy = clusterRank(clusterOf(y));
  if (cx !== cy) return cx - cy;
  const mx = pool[x]!.mid;
  const my = pool[y]!.mid;
  return my[1] - mx[1] || mx[0] - my[0];
});

const counters = new Map<ZoneCluster, number>();
const zones: GeneratedZone[] = ordered.map((i) => {
  const s = pool[i]!;
  const cluster = clusterOf(i);
  const n = (counters.get(cluster) ?? 0) + 1;
  counters.set(cluster, n);

  // Usable stretches between the exclusions -> number of candidate points.
  let candidates = 0;
  let cursor = s.a;
  for (const interval of s.intervals) {
    candidates += candidateCount(interval.from - cursor);
    cursor = interval.to;
  }
  candidates += candidateCount(s.b - cursor);

  return {
    code: `${cluster}-${String(n).padStart(3, "0")}`,
    name: s.chain.name,
    cluster,
    tier: tierOf(s.mid),
    highway: s.chain.highway,
    lengthM: s.b - s.a,
    effectiveLengthM: s.effectiveM,
    capacity: computeCapacity(s.effectiveM),
    candidates,
    line: toLL(subLine(s.chain.line, s.a, s.b)),
    mid: s.mid,
    midLonLat: round6(projection.toLonLat(s.mid)),
    exclusions: s.intervals
      .filter((x) => x.to - x.from >= 0.5)
      .map((x) => ({
        reasons: [...x.reasons].sort(),
        lengthM: x.to - x.from,
        line: toLL(subLine(s.chain.line, x.from, x.to)),
      })),
  };
});

function featureLines(items: unknown[]): string {
  return `{"type":"FeatureCollection","features":[\n${items.map((f) => JSON.stringify(f)).join(",\n")}\n]}\n`;
}

await mkdir(path.dirname(ZONES_FILE), { recursive: true });
await writeFile(
  ZONES_FILE,
  featureLines(
    zones.map((z) => ({
      type: "Feature",
      properties: { code: z.code, name: z.name, cluster: z.cluster, tier: z.tier, demo: true },
      geometry: { type: "LineString", coordinates: z.line },
    })),
  ),
);
await writeFile(
  EXCLUSIONS_FILE,
  featureLines(
    zones.flatMap((z) =>
      z.exclusions.map((x) => ({
        type: "Feature",
        properties: { zone_code: z.code, reason: x.reasons.join("+") },
        geometry: { type: "LineString", coordinates: x.line },
      })),
    ),
  ),
);

const result: GenerationResult = {
  zones,
  clusters: clusterInfo,
  skippedKm,
  eligibleKm,
  pool: pool.map((s) => ({ mid: s.mid, name: s.chain.name })),
  cityPolygons,
  cityAreaKm2: polygonsArea(cityPolygons) / 1e6,
  projection,
  cityCenter: centerCluster.center,
  shortage,
};
await writeReports(result, { reportFile: REPORT_FILE, coverageFile: COVERAGE_FILE });
console.log(`\nWrote ${ZONES_FILE}\n      ${EXCLUSIONS_FILE}`);
