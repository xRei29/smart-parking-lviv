import { randInt, randRange, createRng, type Rng } from "./rng.js";

/** The center of Lviv (Rynok square): the scenarios are spread around it. */
export const CENTER = { lat: 49.8419, lng: 24.0315 };
/** The first stop is inside this radius, the others follow within the larger one. */
export const FIRST_STOP_RADIUS_M = 1500;
export const MAX_RADIUS_M = 2000;
/** The next stop of an errand chain is this far from the previous one. */
export const HOP_MIN_M = 150;
export const HOP_MAX_M = 1500;

export interface ScenarioStop {
  label: string;
  lat: number;
  lng: number;
  dwellMin: number;
}

export interface Scenario {
  id: number;
  stops: ScenarioStop[];
  /** ISO time with the Kyiv offset. */
  arrivalAt: string;
}

const M_PER_DEG_LAT = 111_320;

/** Moves a point by `distanceM` in direction `bearingRad` (flat-earth maths is fine at 2 km). */
export function offsetPoint(
  from: { lat: number; lng: number },
  distanceM: number,
  bearingRad: number,
): { lat: number; lng: number } {
  const dLat = (distanceM * Math.cos(bearingRad)) / M_PER_DEG_LAT;
  const dLng =
    (distanceM * Math.sin(bearingRad)) / (M_PER_DEG_LAT * Math.cos((from.lat * Math.PI) / 180));
  return { lat: from.lat + dLat, lng: from.lng + dLng };
}

export function distanceFromCenterM(point: { lat: number; lng: number }): number {
  const dy = (point.lat - CENTER.lat) * M_PER_DEG_LAT;
  const dx = (point.lng - CENTER.lng) * M_PER_DEG_LAT * Math.cos((CENTER.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

function randomPointInDisk(rng: Rng, radiusM: number): { lat: number; lng: number } {
  // sqrt makes the points uniform over the area, not clustered at the center
  return offsetPoint(CENTER, radiusM * Math.sqrt(rng()), randRange(rng, 0, 2 * Math.PI));
}

/** One week in November 2026 (Mon 9 - Sun 15): the Kyiv offset is +02:00 after the clocks change. */
const WEEK_START_DAY = 9;

function randomArrival(rng: Rng): string {
  const day = WEEK_START_DAY + randInt(rng, 0, 6);
  const minuteOfDay = randInt(rng, 7 * 12, 22 * 12) * 5; // 07:00..22:00 in 5-minute steps
  const pad = (n: number) => String(n).padStart(2, "0");
  return `2026-11-${pad(day)}T${pad(Math.floor(minuteOfDay / 60))}:${pad(minuteOfDay % 60)}:00+02:00`;
}

/**
 * Random errand chains in the center of Lviv (PLAN section 12): 1-5 stops, dwell 15-180 minutes
 * in steps of 5, a random hour of arrival. The first stop is random; each next stop is a random
 * hop from the previous one, so the set has both near and far stops. The same seed gives the
 * same scenarios.
 */
export function generateScenarios(count: number, seed: number): Scenario[] {
  const rng = createRng(seed);
  const scenarios: Scenario[] = [];
  for (let id = 1; id <= count; id++) {
    const stopCount = randInt(rng, 1, 5);
    const points = [randomPointInDisk(rng, FIRST_STOP_RADIUS_M)];
    while (points.length < stopCount) {
      const previous = points[points.length - 1]!;
      const next = offsetPoint(
        previous,
        randRange(rng, HOP_MIN_M, HOP_MAX_M),
        randRange(rng, 0, 2 * Math.PI),
      );
      if (distanceFromCenterM(next) <= MAX_RADIUS_M) points.push(next);
    }
    scenarios.push({
      id,
      arrivalAt: randomArrival(rng),
      stops: points.map((p, i) => ({
        label: `S${id}.${i + 1}`,
        lat: Number(p.lat.toFixed(6)),
        lng: Number(p.lng.toFixed(6)),
        dwellMin: randInt(rng, 3, 36) * 5,
      })),
    });
  }
  return scenarios;
}
