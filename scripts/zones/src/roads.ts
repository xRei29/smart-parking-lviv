// Road-network helpers shared by the zone generator and the OSM parking builder:
//   - merging OSM ways of one street into continuous chains;
//   - finding where parking is not allowed along a line (crossings, junctions, driveways).
import { CONFIG } from "./config.js";
import { distToSegment, type Line, type Projection, type XY } from "./geo.js";
import type { OsmFeature, Position } from "./osm.js";

export type EventKind = "crossing" | "junction" | "driveway";

/** A spot along a line (distance in meters from its start) that blocks parking around it. */
export interface RoadEvent {
  d: number;
  kind: EventKind;
}

/** A merged stretch of the line where parking is excluded. */
export interface Interval {
  from: number;
  to: number;
  reasons: Set<EventKind>;
}

export const keyOf = (p: Position): string => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;

const BUFFER: Record<EventKind, number> = {
  crossing: CONFIG.crossingBufferM,
  junction: CONFIG.junctionBufferM,
  driveway: CONFIG.drivewayBufferM,
};

// ---- merging ways into chains ------------------------------------------------------------

export interface ChainWay {
  /** OSM id like "w123". */
  id: string;
  name: string;
  highway: string;
  /** Ways are merged only inside one group (the street name, or name + parking sides). */
  group: string;
  ll: Position[];
}

export interface RawChain {
  id: string;
  name: string;
  highway: string;
  group: string;
  ll: Position[];
}

function wayOrder(a: ChainWay, b: ChainWay): number {
  return Number(a.id.slice(1)) - Number(b.id.slice(1));
}

/**
 * Joins ways of one group end to end, but only where exactly two way-ends of the group meet.
 * Deterministic: ways and groups are processed in a fixed order.
 */
export function buildChains(ways: ChainWay[]): RawChain[] {
  const byGroup = new Map<string, ChainWay[]>();
  for (const w of [...ways].sort(wayOrder))
    byGroup.set(w.group, [...(byGroup.get(w.group) ?? []), w]);

  const chains: RawChain[] = [];
  for (const [group, items] of [...byGroup].sort((a, b) => a[0].localeCompare(b[0], "uk"))) {
    type End = { way: number; end: 0 | 1 };
    const endpoints = new Map<string, End[]>();
    items.forEach((w, i) => {
      for (const end of [0, 1] as const) {
        const k = keyOf(end === 0 ? w.ll[0]! : w.ll[w.ll.length - 1]!);
        endpoints.set(k, [...(endpoints.get(k) ?? []), { way: i, end }]);
      }
    });

    const used = new Array<boolean>(items.length).fill(false);
    items.forEach((first, i) => {
      if (used[i]) return;
      used[i] = true;
      let ll = [...first.ll];
      let tail: End = { way: i, end: 1 };
      let head: End = { way: i, end: 0 };

      for (;;) {
        const list = endpoints.get(keyOf(ll[ll.length - 1]!)) ?? [];
        const other = list.find((e) => !(e.way === tail.way && e.end === tail.end));
        if (list.length !== 2 || !other || used[other.way]) break;
        const next = items[other.way]!.ll;
        used[other.way] = true;
        ll = ll.concat((other.end === 0 ? next : [...next].reverse()).slice(1));
        tail = { way: other.way, end: other.end === 0 ? 1 : 0 };
      }
      for (;;) {
        const list = endpoints.get(keyOf(ll[0]!)) ?? [];
        const other = list.find((e) => !(e.way === head.way && e.end === head.end));
        if (list.length !== 2 || !other || used[other.way]) break;
        const prev = items[other.way]!.ll;
        used[other.way] = true;
        ll = (other.end === 1 ? prev : [...prev].reverse()).slice(0, -1).concat(ll);
        head = { way: other.way, end: other.end === 1 ? 0 : 1 };
      }
      chains.push({ id: first.id, name: first.name, highway: first.highway, group, ll });
    });
  }
  return chains;
}

// ---- exclusions along a line -------------------------------------------------------------

const GRID_M = 25;

/** Knows every junction, driveway and crossing of the loaded OSM road network. */
export class RoadIndex {
  /** Incident edges per vertex over all drivable roads; >= 3 means a junction. */
  private readonly degree = new Map<string, number>();
  private readonly serviceKeys = new Set<string>();
  private readonly crossingKeys = new Set<string>();
  private readonly crossingGrid = new Map<string, XY[]>();

  constructor(features: OsmFeature[], projection: Projection) {
    const junctionClasses = new Set<string>(CONFIG.junctionHighwayClasses);
    const drivewayClasses = new Set<string>(CONFIG.drivewayHighwayClasses);

    for (const f of features) {
      const highway = f.tags["highway"];
      if (!highway) continue;

      if (f.geometry.type === "Point") {
        if (highway === "crossing") {
          this.crossingKeys.add(keyOf(f.geometry.coordinates));
          const p = projection.toXY(f.geometry.coordinates);
          const cell = `${Math.floor(p[0] / GRID_M)},${Math.floor(p[1] / GRID_M)}`;
          this.crossingGrid.set(cell, [...(this.crossingGrid.get(cell) ?? []), p]);
        }
        continue;
      }
      if (f.geometry.type !== "LineString") continue;
      const ll = f.geometry.coordinates;

      if (junctionClasses.has(highway)) {
        ll.forEach((p, i) => {
          const k = keyOf(p);
          this.degree.set(k, (this.degree.get(k) ?? 0) + (i === 0 || i === ll.length - 1 ? 1 : 2));
        });
      }
      if (drivewayClasses.has(highway)) ll.forEach((p) => this.serviceKeys.add(keyOf(p)));
    }
  }

  /** Blocking spots along `line` (the projected version of `ll`). */
  computeEvents(ll: Position[], line: Line): RoadEvent[] {
    const events: RoadEvent[] = [];
    const last = ll.length - 1;
    ll.forEach((p, i) => {
      const k = keyOf(p);
      const deg = this.degree.get(k) ?? 0;
      // Inside a chain 3+ incident edges is a junction; at a chain end 2+ means it meets another road.
      if (i === 0 || i === last ? deg >= 2 : deg >= 3)
        events.push({ d: line.cum[i]!, kind: "junction" });
      if (this.serviceKeys.has(k)) events.push({ d: line.cum[i]!, kind: "driveway" });
      if (this.crossingKeys.has(k)) events.push({ d: line.cum[i]!, kind: "crossing" });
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
          for (const p of this.crossingGrid.get(`${cx},${cy}`) ?? []) {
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
}

/** Excluded stretches of [a, b], merged where they touch or overlap. */
export function intervalsFor(events: RoadEvent[], a: number, b: number): Interval[] {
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
