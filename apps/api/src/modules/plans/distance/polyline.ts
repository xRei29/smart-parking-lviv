import type { LatLng } from "@smart-parking/domain";

/**
 * Encodes points as a Google/OSRM "polyline" (precision 5, about 1 m).
 *
 * OSRM reads the whole request from the URL and rejects requests longer than about 8 KB.
 * 400 parking candidates as plain "lng,lat;" would be ~7-8 KB; the polyline form is 3-4 times shorter.
 */
export function encodePolyline(points: LatLng[]): string {
  let previousLat = 0;
  let previousLng = 0;
  let out = "";
  for (const point of points) {
    const lat = Math.round(point.lat * 1e5);
    const lng = Math.round(point.lng * 1e5);
    out += encodeNumber(lat - previousLat) + encodeNumber(lng - previousLng);
    previousLat = lat;
    previousLng = lng;
  }
  return out;
}

function encodeNumber(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let chunk = "";
  while (v >= 0x20) {
    chunk += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return chunk + String.fromCharCode(v + 63);
}
