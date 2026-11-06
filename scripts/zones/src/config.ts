// Configuration of the demo zone generator.
// Everything here is a DEMO assumption, not a city regulation.

export const CONFIG = {
  /** Fixed seed: the same OSM data and config always produce the same zones. */
  seed: 20261106,

  /** How many zones to generate over the whole city. */
  targetZones: 500,

  /** Each demo cluster must get at least this many zones (the rest is spread over the city). */
  minClusterZones: 40,
  /** A cluster must have this many times minClusterZones of eligible sections to choose from. */
  clusterPoolFactor: 1.5,

  /** Zone (street section) length limits, meters. */
  zoneLengthM: { min: 80, max: 250 },
  /** Minimum free distance between two zones on the same street, meters. */
  minGapOnStreetM: 30,
  /** Sections whose usable length (after exclusions) is shorter than this are dropped. */
  minEffectiveLengthM: 40,

  /**
   * Exclusion buffers: how far on each side of a feature parking is not allowed.
   * demo placeholder: NOT taken from the traffic rules (ПДР) or Lviv regulations.
   * The project owner will verify these values against the real rules.
   */
  crossingBufferM: 5, // demo placeholder
  junctionBufferM: 10, // demo placeholder
  drivewayBufferM: 3, // demo placeholder

  /** A crossing node farther than this from the road line is not attached to it, meters. */
  crossingSnapM: 3,

  /** Road classes that can become parking zones (named streets only). */
  zoneHighwayClasses: ["primary", "secondary", "tertiary", "residential"],
  /** Road classes that count when detecting junctions. */
  junctionHighwayClasses: [
    "primary",
    "secondary",
    "tertiary",
    "residential",
    "unclassified",
    "living_street",
    "primary_link",
    "secondary_link",
    "tertiary_link",
    "trunk",
    "trunk_link",
  ],
  /** Service ways touching a zone street are treated as driveways / yard exits. */
  drivewayHighwayClasses: ["service"],

  /** Tier by distance from the city center (the center of cluster "center"), meters. */
  tiers: { aMaxM: 1000, bMaxM: 2500 },

  /** Where each demo cluster starts; the radius grows in steps until enough sections are found. */
  clusterRadii: {
    center: { startM: 500, stepM: 100, maxM: 3000 },
    drahomanova: { startM: 450, stepM: 100, maxM: 3000 },
    "chervonoi-kalyny": { startM: 350, stepM: 100, maxM: 3000 },
  },

  /** Coverage report: spacing of the grid used to look for areas without eligible roads. */
  coverageGridM: 250,
  /** A grid point or road section farther than this from any zone / road is reported as a gap. */
  coverageGapM: 800,
} as const;

export type ClusterId = "center" | "drahomanova" | "chervonoi-kalyny";
export type ZoneCluster = ClusterId | "city";
export type Tier = "A" | "B" | "C";
