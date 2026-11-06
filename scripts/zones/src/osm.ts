import { readFile } from "node:fs/promises";
import { BOUNDS_FILE, FEATURES_FILE } from "./paths.js";

export type Position = [lon: number, lat: number];

export interface OsmFeature {
  /** Unique id like "w12345" (way), "n678" (node), "r9" (relation / area). */
  id: string;
  tags: Record<string, string>;
  geometry:
    | { type: "Point"; coordinates: Position }
    | { type: "LineString"; coordinates: Position[] }
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] }
    | { type: "MultiLineString"; coordinates: Position[][] };
}

/** Reads the GeoJSON-lines file written by `extract.ts`. */
export async function readFeatures(): Promise<OsmFeature[]> {
  const text = await readFile(FEATURES_FILE, "utf8");
  const features: OsmFeature[] = [];
  // geojsonseq may prefix each record with the ASCII record separator (0x1e).
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replaceAll("\u001e", "").trim();
    if (!line) continue;
    const feature = JSON.parse(line) as {
      id?: string;
      properties?: Record<string, string>;
      geometry: OsmFeature["geometry"];
    };
    features.push({
      id: String(feature.id ?? feature.properties?.["@id"] ?? ""),
      tags: feature.properties ?? {},
      geometry: feature.geometry,
    });
  }
  return features;
}

/** All vertices of a geometry, flattened. */
export function vertices(geometry: OsmFeature["geometry"]): Position[] {
  switch (geometry.type) {
    case "Point":
      return [geometry.coordinates];
    case "LineString":
      return geometry.coordinates;
    case "Polygon":
    case "MultiLineString":
      return geometry.coordinates.flat();
    case "MultiPolygon":
      return geometry.coordinates.flat(2);
  }
}

/** Simple centroid: the mean of all vertices. Good enough for locating a street or square. */
export function centroid(geometry: OsmFeature["geometry"]): Position {
  const points = vertices(geometry);
  const sum = points.reduce<Position>((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

/** Distance in meters between two lon/lat points (haversine). */
export function distanceM(a: Position, b: Position): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Length in meters of a polyline of lon/lat points. */
export function polylineLengthM(points: Position[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distanceM(points[i - 1]!, points[i]!);
  return total;
}

/** Polygons of the Lviv city boundary: array of polygons, each an array of rings (first = outer). */
export async function readCityBoundary(): Promise<Position[][][]> {
  const text = await readFile(BOUNDS_FILE, "utf8");
  const collection = JSON.parse(text) as {
    features: { properties: Record<string, string>; geometry: OsmFeature["geometry"] }[];
  };
  const city = collection.features.find(
    (f) => f.properties["name"] === "Львів" && f.properties["place"] === "city",
  );
  if (!city) throw new Error("Lviv boundary not found. Run `pnpm zones:extract` first.");
  if (city.geometry.type === "Polygon") return [city.geometry.coordinates];
  if (city.geometry.type === "MultiPolygon") return city.geometry.coordinates;
  throw new Error(`Unexpected boundary geometry: ${city.geometry.type}`);
}
