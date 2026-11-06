// Pure geometry rules for OSM parking sites: duplicates and overlap with the official lots.
// Everything works in local meters (see Projection in @smart-parking/zones/geo).
import {
  dist,
  distToPolyline,
  pointInPolygons,
  type PolygonXY,
  type XY,
} from "@smart-parking/zones/geo";

export interface Candidate {
  id: string;
  /** Higher priority wins when two candidates overlap. */
  priority: number;
  /** Polygon geometry (parking lots). */
  polygons?: PolygonXY[];
  /** Line geometry (street parking, or an open mapped strip). */
  line?: XY[];
  /** Point geometry (a parking node). */
  point?: XY;
  /** True for street parking derived from parking:* tags on a road. */
  streetWay?: boolean;
  /** True for amenity=parking mapped along the curb (parking=street_side|lane). */
  curbside?: boolean;
  /** Representative points: vertices and the center. */
  samples: XY[];
}

/** Distance from a point to the closest edge of a polygon set, 0 if inside. */
export function distToPolygons(p: XY, polygons: PolygonXY[]): number {
  if (pointInPolygons(p, polygons)) return 0;
  let best = Infinity;
  for (const polygon of polygons) {
    for (const ring of polygon) best = Math.min(best, distToPolyline(p, ring));
  }
  return best;
}

function minDistToCandidate(p: XY, c: Candidate): number {
  if (c.polygons) return distToPolygons(p, c.polygons);
  if (c.line) return distToPolyline(p, c.line);
  if (c.point) return dist(p, c.point);
  return Infinity;
}

/**
 * Removes duplicates, keeping the highest-priority candidate:
 *  - a polygon is dropped if at least half of its sample points lie inside a kept polygon;
 *  - a point is dropped if inside a kept polygon or within 15 m of a kept point;
 *  - an open strip (non-street line) is dropped if its middle is within 10 m of a kept polygon;
 *  - a street way is dropped if curbside parking is mapped within 10 m of its middle.
 */
export function dedupe(candidates: Candidate[]): { kept: Candidate[]; dropped: Candidate[] } {
  const ordered = [...candidates].sort(
    (a, b) => b.priority - a.priority || a.id.localeCompare(b.id),
  );
  const kept: Candidate[] = [];
  const dropped: Candidate[] = [];

  for (const c of ordered) {
    const middle = c.samples[Math.floor(c.samples.length / 2)]!;
    let duplicate = false;

    for (const k of kept) {
      if (c.polygons && k.polygons) {
        // Vertices of a duplicate lie exactly on the border, so "inside" allows 1 m of slack.
        const inside = c.samples.filter((p) => distToPolygons(p, k.polygons!) <= 1).length;
        if (inside >= Math.ceil(c.samples.length / 2)) duplicate = true;
      } else if (c.point) {
        if (k.polygons && pointInPolygons(c.point, k.polygons)) duplicate = true;
        else if (k.point && dist(c.point, k.point) < 15) duplicate = true;
      } else if (c.line && !c.streetWay) {
        if (k.polygons && distToPolygons(middle, k.polygons) <= 10) duplicate = true;
      } else if (c.streetWay) {
        if (k.curbside && minDistToCandidate(middle, k) <= 10) duplicate = true;
      }
      if (duplicate) break;
    }
    (duplicate ? dropped : kept).push(c);
  }
  return { kept, dropped };
}

/** An official lot, as lines and/or points in local meters. */
export interface RealGeometry {
  lines: XY[][];
  points: XY[];
}

/** True if any sample of the candidate is closer than `radiusM` to an official lot. */
export function isNearReal(samples: XY[], real: RealGeometry, radiusM: number): boolean {
  for (const p of samples) {
    for (const line of real.lines) if (distToPolyline(p, line) < radiusM) return true;
    for (const q of real.points) if (dist(p, q) < radiusM) return true;
  }
  return false;
}
