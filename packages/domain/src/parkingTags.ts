// Parsing of OpenStreetMap parking tags. Pure functions on a tag dictionary.
export type Tags = Record<string, string | undefined>;
export type Side = "left" | "right";

/** Tag values that mean "no parking on this side". */
const NO_PARKING_VALUES = new Set([
  "no",
  "none",
  "separate",
  "no_parking",
  "no_stopping",
  "no_standing",
]);
const ORIENTATIONS = new Set(["parallel", "perpendicular", "diagonal"]);
const PRIVATE_ACCESS = new Set([
  "private",
  "customers",
  "no",
  "permit",
  "residents",
  "employees",
  "staff",
  "delivery",
]);

/** Parses a non-negative integer tag value; anything else (e.g. "yes", "10-20") is `null`. */
export function parseCount(value: string | undefined): number | null {
  if (value === undefined || !/^\s*\d+\s*$/.test(value)) return null;
  return Number.parseInt(value, 10);
}

function parseFee(value: string | undefined): boolean | null {
  if (value === "yes") return true;
  if (value === "no") return false;
  return null;
}

export interface StreetParking {
  /** Sides of the road that have parking. */
  sides: Side[];
  /** parallel | perpendicular | diagonal, if mapped. */
  orientation: string | null;
  fee: boolean | null;
  /** Sum of per-side `capacity` tags if every parking side has one, else null. */
  capacity: number | null;
}

function sideValue(tags: Tags, side: Side): string | undefined {
  return (
    tags[`parking:${side}`] ??
    tags[`parking:lane:${side}`] ??
    tags["parking:both"] ??
    tags["parking:lane:both"] ??
    tags["parking:lane"]
  );
}

/**
 * Parking along a road, from `parking:left|right|both` and `parking:lane:left|right|both`.
 * Returns null when no side has parking.
 */
export function parseStreetParking(tags: Tags): StreetParking | null {
  const sides: Side[] = [];
  let orientation: string | null = null;
  let fee: boolean | null = null;
  const capacities: (number | null)[] = [];

  for (const side of ["left", "right"] as const) {
    const value = sideValue(tags, side);
    if (value === undefined || NO_PARKING_VALUES.has(value)) continue;
    const condition = tags[`parking:condition:${side}`] ?? tags["parking:condition:both"];
    if (condition !== undefined && NO_PARKING_VALUES.has(condition)) continue;

    sides.push(side);
    orientation ??=
      tags[`parking:${side}:orientation`] ??
      tags["parking:both:orientation"] ??
      (ORIENTATIONS.has(value) ? value : null);
    fee ??= parseFee(tags[`parking:${side}:fee`] ?? tags["parking:both:fee"]);
    capacities.push(parseCount(tags[`parking:${side}:capacity`] ?? tags["parking:both:capacity"]));
  }
  if (sides.length === 0) return null;

  const allTagged = capacities.every((c) => c !== null);
  return {
    sides,
    orientation,
    fee,
    capacity: allTagged ? capacities.reduce<number>((sum, c) => sum + (c ?? 0), 0) : null,
  };
}

export type AreaKind = "lot" | "multi_storey" | "underground" | "street" | "point";

export interface ParkingArea {
  kind: AreaKind;
  /** False for private, customers-only, permit-only parking, etc. */
  isPublic: boolean;
  capacity: number | null;
  capacityDisabled: number | null;
  fee: boolean | null;
}

/** Parking mapped as an object (`amenity=parking`): a lot, a garage, a street-side strip. */
export function parseParkingArea(tags: Tags): ParkingArea | null {
  if (tags["amenity"] !== "parking") return null;

  const type = tags["parking"];
  let kind: AreaKind = "lot";
  if (type === "multi-storey" || type === "rooftop") kind = "multi_storey";
  else if (type === "underground") kind = "underground";
  else if (type === "street_side" || type === "lane" || type === "on_kerb") kind = "street";

  // Garage boxes and carports are not public parking.
  const privateType = type === "garage_boxes" || type === "carports";
  const access = tags["access"];
  return {
    kind,
    isPublic: !privateType && !(access !== undefined && PRIVATE_ACCESS.has(access)),
    capacity: parseCount(tags["capacity"]),
    capacityDisabled: parseCount(tags["capacity:disabled"]),
    fee: parseFee(tags["fee"]),
  };
}
