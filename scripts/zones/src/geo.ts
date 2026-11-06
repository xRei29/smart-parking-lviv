// Small planar-geometry helpers. Lon/lat is projected to local meters around Lviv
// (equirectangular), which is accurate to well under 1% inside the city.
import type { Position } from "./osm.js";

export type XY = [x: number, y: number];

const METERS_PER_DEGREE = 111_195;

export class Projection {
  private readonly kx: number;

  constructor(
    private readonly lon0: number,
    private readonly lat0: number,
  ) {
    this.kx = METERS_PER_DEGREE * Math.cos((lat0 * Math.PI) / 180);
  }

  toXY(p: Position): XY {
    return [(p[0] - this.lon0) * this.kx, (p[1] - this.lat0) * METERS_PER_DEGREE];
  }

  toLonLat(q: XY): Position {
    return [this.lon0 + q[0] / this.kx, this.lat0 + q[1] / METERS_PER_DEGREE];
  }
}

export function dist(a: XY, b: XY): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** A polyline with cumulative distances, so positions can be addressed by "meters along". */
export interface Line {
  pts: XY[];
  /** cum[i] = distance along the line to pts[i]. */
  cum: number[];
  length: number;
}

export function makeLine(pts: XY[]): Line {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + dist(pts[i - 1]!, pts[i]!));
  return { pts, cum, length: cum[cum.length - 1]! };
}

/** Index of the segment containing distance `d` (segment i runs from pts[i] to pts[i+1]). */
function segmentAt(line: Line, d: number): number {
  let lo = 0;
  let hi = line.pts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (line.cum[mid]! <= d) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function pointAt(line: Line, d: number): XY {
  const clamped = Math.min(Math.max(d, 0), line.length);
  const i = segmentAt(line, clamped);
  const a = line.pts[i]!;
  const b = line.pts[i + 1]!;
  const segLength = line.cum[i + 1]! - line.cum[i]!;
  const t = segLength === 0 ? 0 : (clamped - line.cum[i]!) / segLength;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The part of the line between distances `from` and `to`, with interpolated end points. */
export function subLine(line: Line, from: number, to: number): XY[] {
  const a = Math.min(Math.max(from, 0), line.length);
  const b = Math.min(Math.max(to, 0), line.length);
  const result: XY[] = [pointAt(line, a)];
  for (let i = 0; i < line.pts.length; i++) {
    if (line.cum[i]! > a && line.cum[i]! < b) result.push(line.pts[i]!);
  }
  result.push(pointAt(line, b));
  return result;
}

/** Distance from point p to segment ab, and the parameter t (0..1) of the closest point. */
export function distToSegment(p: XY, a: XY, b: XY): { dist: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return { dist: Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t)), t };
}

export function distToPolyline(p: XY, pts: XY[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    best = Math.min(best, distToSegment(p, pts[i - 1]!, pts[i]!).dist);
  }
  return best;
}

export function pointInRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** A polygon is an array of rings; the first is the outer ring, the rest are holes. */
export type PolygonXY = XY[][];

export function pointInPolygon(p: XY, polygon: PolygonXY): boolean {
  if (!pointInRing(p, polygon[0]!)) return false;
  return !polygon.slice(1).some((hole) => pointInRing(p, hole));
}

export function pointInPolygons(p: XY, polygons: PolygonXY[]): boolean {
  return polygons.some((polygon) => pointInPolygon(p, polygon));
}

export function ringArea(ring: XY[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return Math.abs(sum) / 2;
}

export function polygonsArea(polygons: PolygonXY[]): number {
  return polygons.reduce(
    (total, polygon) =>
      total + ringArea(polygon[0]!) - polygon.slice(1).reduce((s, hole) => s + ringArea(hole), 0),
    0,
  );
}

// --- deterministic randomness -------------------------------------------------------------

/** FNV-1a hash of a string, used to derive independent seeds. */
export function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** mulberry32: small seeded PRNG returning numbers in [0, 1). */
export function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
