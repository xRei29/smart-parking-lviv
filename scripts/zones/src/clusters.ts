// Finds the three demo clusters in the OSM data by the names of their defining streets.
import type { ClusterId } from "./config.js";
import {
  centroid,
  distanceM,
  polylineLengthM,
  vertices,
  type OsmFeature,
  type Position,
} from "./osm.js";

interface ClusterSearch {
  id: ClusterId;
  title: string;
  /** Exact OSM names (name:uk or name) of the objects that define the cluster. */
  names: RegExp[];
  /** Same-named objects farther than this from the median of all matches are ignored. */
  maxFromMedianM: number;
}

const CLUSTER_SEARCH: ClusterSearch[] = [
  { id: "center", title: "Центр (площа Ринок)", names: [/^площа Ринок$/], maxFromMedianM: 500 },
  {
    id: "drahomanova",
    title: "Драгоманова та проспект Шевченка",
    names: [/^вулиця Михайла Драгоманова$/, /^проспект Тараса Шевченка$/],
    maxFromMedianM: 1500,
  },
  {
    id: "chervonoi-kalyny",
    title: "Проспект Червоної Калини",
    names: [/^проспект Червоної Калини$/],
    // The avenue is ~4 km long, so keep everything along it.
    maxFromMedianM: 3000,
  },
];

/** Road classes cars can drive on. "pedestrian" is kept only so the square itself is found. */
const DRIVABLE = new Set([
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
  "pedestrian",
]);

export function nameOf(feature: OsmFeature): string {
  return feature.tags["name:uk"] ?? feature.tags["name"] ?? "";
}

function isCandidate(feature: OsmFeature): boolean {
  if (feature.geometry.type === "Point") return false;
  if (feature.tags["place"] === "square") return true;
  return DRIVABLE.has(feature.tags["highway"] ?? "");
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

export interface ResolvedCluster {
  id: ClusterId;
  title: string;
  /** Length-weighted center of the defining objects. */
  center: Position;
  /** The OSM objects that define the cluster (after dropping far-away same-named ones). */
  objects: OsmFeature[];
  dropped: OsmFeature[];
  totalLengthM: number;
  farthestM: number;
}

/** Returns the clusters that were found; missing ones are left out. */
export function resolveClusters(allFeatures: OsmFeature[]): ResolvedCluster[] {
  const features = allFeatures.filter(isCandidate);
  const result: ResolvedCluster[] = [];

  for (const search of CLUSTER_SEARCH) {
    const all = features.filter((f) => search.names.some((pattern) => pattern.test(nameOf(f))));
    if (all.length === 0) continue;

    const medianPoint: Position = [
      median(all.map((f) => centroid(f.geometry)[0])),
      median(all.map((f) => centroid(f.geometry)[1])),
    ];
    const objects = all.filter(
      (f) => distanceM(centroid(f.geometry), medianPoint) <= search.maxFromMedianM,
    );
    const dropped = all.filter((f) => !objects.includes(f));

    let weightSum = 0;
    let lon = 0;
    let lat = 0;
    let totalLengthM = 0;
    for (const f of objects) {
      const c = centroid(f.geometry);
      const length = polylineLengthM(vertices(f.geometry));
      lon += c[0] * Math.max(length, 1);
      lat += c[1] * Math.max(length, 1);
      weightSum += Math.max(length, 1);
      totalLengthM += length;
    }
    const center: Position = [lon / weightSum, lat / weightSum];
    const farthestM = Math.max(...objects.map((f) => distanceM(center, centroid(f.geometry))));
    result.push({
      id: search.id,
      title: search.title,
      center,
      objects,
      dropped,
      totalLengthM,
      farthestM,
    });
  }
  return result;
}
