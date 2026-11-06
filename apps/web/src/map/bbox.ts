/** A map view rectangle in degrees. */
export interface Bbox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Grid for snapping: nearby views share one request and one cache entry. */
const SNAP_DEG = 0.01;

/** Grows the box by `ratio` of its size on every side, so small pans do not need a new request. */
export function padBbox(b: Bbox, ratio = 0.25): Bbox {
  const dx = (b.east - b.west) * ratio;
  const dy = (b.north - b.south) * ratio;
  return { west: b.west - dx, south: b.south - dy, east: b.east + dx, north: b.north + dy };
}

/** Rounds outward to the snap grid and clamps to valid coordinates. */
export function snapBbox(b: Bbox, step = SNAP_DEG): Bbox {
  // Rounding to 6 decimals removes floating-point noise like 49.800000000000004.
  const clean = (v: number): number => Number(v.toFixed(6));
  const clamp = (v: number, min: number, max: number): number =>
    clean(Math.min(max, Math.max(min, v)));
  return {
    west: clamp(Math.floor(clean(b.west / step)) * step, -180, 180),
    south: clamp(Math.floor(clean(b.south / step)) * step, -90, 90),
    east: clamp(Math.ceil(clean(b.east / step)) * step, -180, 180),
    north: clamp(Math.ceil(clean(b.north / step)) * step, -90, 90),
  };
}

/** The `bbox` query parameter of GET /sites: "minLon,minLat,maxLon,maxLat". */
export function bboxParam(b: Bbox): string {
  return [b.west, b.south, b.east, b.north].map((v) => v.toFixed(3)).join(",");
}

/** Padded, snapped bbox parameter for a visible map rectangle. */
export function requestBbox(visible: Bbox): string {
  return bboxParam(snapBbox(padBbox(visible)));
}
