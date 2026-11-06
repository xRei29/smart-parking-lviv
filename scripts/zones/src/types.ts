import type { ClusterId, Tier, ZoneCluster } from "./config.js";
import type { PolygonXY, Projection, XY } from "./geo.js";
import type { Position } from "./osm.js";

export interface GeneratedZone {
  code: string;
  name: string;
  cluster: ZoneCluster;
  tier: Tier;
  /** OSM road class of the street, e.g. "residential". */
  highway: string;
  lengthM: number;
  effectiveLengthM: number;
  capacity: number;
  /** Number of parking candidate points the database will get for this zone (estimate). */
  candidates: number;
  /** Zone geometry, lon/lat. */
  line: Position[];
  mid: XY;
  midLonLat: Position;
  exclusions: { reasons: string[]; lengthM: number; line: Position[] }[];
}

export interface ClusterInfo {
  id: ClusterId;
  title: string;
  center: Position;
  /** Final search radius (meters) after growing it until enough sections were found. */
  radiusM: number;
  startRadiusM: number;
  poolSections: number;
  /** Zones picked for this cluster in the guarantee phase (before the city-wide phase). */
  guaranteed: number;
  shortage: number;
}

export interface GenerationResult {
  zones: GeneratedZone[];
  clusters: ClusterInfo[];
  /** Kilometers of eligible-class roads that were skipped, by reason. */
  skippedKm: Record<string, number>;
  eligibleKm: number;
  /** Midpoints of all eligible sections (the pool zones were chosen from). */
  pool: { mid: XY; name: string }[];
  cityPolygons: PolygonXY[];
  cityAreaKm2: number;
  projection: Projection;
  cityCenter: Position;
  /** Zones missing compared to targetZones (0 if the target was reached). */
  shortage: number;
}
