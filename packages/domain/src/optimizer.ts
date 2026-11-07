// The parking optimizer core (PLAN.md §7). A pure function of its input: the database and the
// routing service are outside; distances arrive as ready matrices.
//
// Cost of one parking place p for a group G of consecutive stops:
//   Cost(p, G) = Fee(p, T_stay) + v * ( Walk(p, G) + Search(p, t) )
//   T_stay     = 1.1 * sum(dwell) + Walk(p, G)
//   Search     = S_max * occupancy(p, t)^4            (S_max = 15 min)
import { computeFee, type Tariff } from "./computeFee.js";
import { dayTypeFor, kyivTime } from "./dayType.js";
import type { DayType } from "./occupancy.js";

export interface Stop {
  label: string;
  lat: number;
  lng: number;
  /** How long the driver stays at this stop, minutes. */
  dwellMin: number;
}

/** Tariff of a parking site as the optimizer needs it. */
export interface SiteTariff extends Tariff {
  /** Cache key: sites of one zone share a tariff. */
  code: string;
  maxStayMin: number | null;
}

/** One place a car can be parked (a candidate point of a site). */
export interface Candidate {
  id: number;
  siteId: number;
  lat: number;
  lng: number;
  /** null = free parking (no tariff zone). */
  tariff: SiteTariff | null;
  /** 24 hourly values 0..1 per day type; null = unknown (assumed 0.5). */
  occupancy: Record<DayType, readonly number[]> | null;
}

export interface OptimizerConfig {
  /** S_max: the longest time spent looking for a place, minutes (reached at 100% occupancy). */
  searchMaxMin: number;
  /** The stay is 10% longer than the sum of the stops' dwell times. */
  stayFactor: number;
  /** Occupancy assumed when a site has no profile. */
  unknownOccupancy: number;
  /** Exponent of the search time: the search grows sharply near a full street. */
  searchExponent: number;
  /** P_repark: extra minutes lost when the driver moves the car to the next parking. */
  reparkMin: number;
  /** Rough time between two groups, used only to guess a group's start before the plan is known. */
  transferEstimateMin: number;
}

export const DEFAULT_OPTIMIZER_CONFIG: OptimizerConfig = {
  searchMaxMin: 15,
  stayFactor: 1.1,
  unknownOccupancy: 0.5,
  searchExponent: 4,
  reparkMin: 8,
  transferEstimateMin: 10,
};

export interface PlanningInput {
  stops: Stop[];
  candidates: Candidate[];
  /** [candidate][stop]: walking minutes between a candidate and a stop (same both ways). */
  walkToStops: number[][];
  /** [stop][stop]: walking minutes between stops. */
  walkBetweenStops: number[][];
  /** Value of one minute of the driver's time, UAH (presets 0.5 / 1.5 / 4). */
  valuePerMin: number;
  /** The longest walk from the parking to any stop of the group, minutes. */
  maxWalkMin: number;
  holidays?: ReadonlySet<string>;
  config?: Partial<OptimizerConfig>;
}

/** Why a candidate could not be used for a group. */
export type Rejection = "unreachable" | "tooFar" | "tooLong";

export interface Evaluation {
  /** Index into `PlanningInput.candidates`. */
  candidateIndex: number;
  /** Indices of the stops served from this parking (consecutive). */
  group: number[];
  startsAt: Date;
  stayMin: number;
  feeUah: number;
  /** Walk "parking -> first stop -> ... -> last stop -> parking", minutes. */
  walkMin: number;
  /** The longest walk from the parking to a stop of the group, minutes. */
  maxWalkToStopMin: number;
  /** Occupancy 0..1 at the start of the group. */
  occupancy: number;
  searchMin: number;
  /** Cost(p, G) in UAH. */
  costUah: number;
}

export type GroupResult = { ok: true; evaluation: Evaluation } | { ok: false; reason: Rejection };

/** Fee function; replaceable in tests (and to count calls). */
export type FeeFn = (tariff: SiteTariff, start: Date, durationMin: number) => number;

/** The real fee calculation (tariff engine), aware of public holidays. */
export const feeWithHolidays =
  (holidays: ReadonlySet<string> = new Set()): FeeFn =>
  (tariff, start, durationMin) =>
    computeFee(tariff, start, new Date(start.getTime() + durationMin * 60_000), holidays).feeUah;

/** Memoizes fees by (tariff, start minute, whole minutes) so equal questions are asked once. */
export function memoizedFee(inner: FeeFn = feeWithHolidays()): {
  fee: FeeFn;
  hits: () => number;
  calls: () => number;
} {
  const cache = new Map<string, number>();
  let hits = 0;
  let calls = 0;
  const fee: FeeFn = (tariff, start, durationMin) => {
    calls++;
    const key = `${tariff.code}|${Math.floor(start.getTime() / 60_000)}|${durationMin}`;
    const known = cache.get(key);
    if (known !== undefined) {
      hits++;
      return known;
    }
    const value = inner(tariff, start, durationMin);
    cache.set(key, value);
    return value;
  };
  return { fee, hits: () => hits, calls: () => calls };
}

/** Occupancy (0..1) of a candidate at an instant, from its hourly profile. */
export function occupancyAt(
  candidate: Candidate,
  at: Date,
  holidays: ReadonlySet<string>,
  unknown: number,
): number {
  if (!candidate.occupancy) return unknown;
  const time = kyivTime(at);
  const value = candidate.occupancy[dayTypeFor(time, holidays)]?.[time.hour];
  return value === undefined ? unknown : value;
}

/** Search time in minutes: S_max * occupancy^exponent. */
export function searchTimeMin(occupancy: number, config: OptimizerConfig): number {
  const clamped = Math.min(1, Math.max(0, occupancy));
  return config.searchMaxMin * clamped ** config.searchExponent;
}

/**
 * Evaluates parking at one candidate for a group of consecutive stops starting at `startsAt`.
 * Returns the cost, or the reason why this candidate is not allowed.
 */
export function evaluateGroup(
  input: PlanningInput,
  candidateIndex: number,
  group: readonly number[],
  startsAt: Date,
  fee: FeeFn = feeWithHolidays(input.holidays),
): GroupResult {
  const config = { ...DEFAULT_OPTIMIZER_CONFIG, ...input.config };
  const candidate = input.candidates[candidateIndex]!;
  const toStops = input.walkToStops[candidateIndex]!;
  const first = group[0]!;
  const last = group[group.length - 1]!;

  // Every stop of the group must be reachable and not too far from the parking.
  let maxWalkToStopMin = 0;
  for (const stop of group) {
    const walk = toStops[stop]!;
    if (!Number.isFinite(walk)) return { ok: false, reason: "unreachable" };
    if (walk > input.maxWalkMin) return { ok: false, reason: "tooFar" };
    maxWalkToStopMin = Math.max(maxWalkToStopMin, walk);
  }

  // Walk(p, G): parking -> first stop -> ... -> last stop -> parking.
  let walkMin = toStops[first]! + toStops[last]!;
  for (let i = 0; i + 1 < group.length; i++) {
    walkMin += input.walkBetweenStops[group[i]!]![group[i + 1]!]!;
  }
  if (!Number.isFinite(walkMin)) return { ok: false, reason: "unreachable" };

  const dwell = group.reduce((sum, stop) => sum + input.stops[stop]!.dwellMin, 0);
  const stayMin = config.stayFactor * dwell + walkMin;
  const tariff = candidate.tariff;
  if (tariff?.maxStayMin != null && stayMin > tariff.maxStayMin) {
    return { ok: false, reason: "tooLong" };
  }

  const feeUah = tariff ? fee(tariff, startsAt, Math.ceil(stayMin)) : 0;
  const occupancy = occupancyAt(
    candidate,
    startsAt,
    input.holidays ?? new Set(),
    config.unknownOccupancy,
  );
  const searchMin = searchTimeMin(occupancy, config);
  const costUah = feeUah + input.valuePerMin * (walkMin + searchMin);

  return {
    ok: true,
    evaluation: {
      candidateIndex,
      group: [...group],
      startsAt,
      stayMin,
      feeUah,
      walkMin,
      maxWalkToStopMin,
      occupancy,
      searchMin,
      costUah,
    },
  };
}

export interface RankedGroup {
  /** Best parking per site, cheapest first (at most `topK`). */
  ranked: Evaluation[];
  /** How many candidates were rejected, by reason. */
  rejected: Record<Rejection, number>;
  evaluated: number;
}

/** The best parkings for ONE group of stops: the best candidate of each site, cheapest first. */
export function rankGroup(
  input: PlanningInput,
  group: readonly number[],
  startsAt: Date,
  topK = 5,
  fee: FeeFn = memoizedFee(feeWithHolidays(input.holidays)).fee,
): RankedGroup {
  const rejected: Record<Rejection, number> = { unreachable: 0, tooFar: 0, tooLong: 0 };
  const bestPerSite = new Map<number, Evaluation>();

  input.candidates.forEach((candidate, index) => {
    const result = evaluateGroup(input, index, group, startsAt, fee);
    if (!result.ok) {
      rejected[result.reason]++;
      return;
    }
    const current = bestPerSite.get(candidate.siteId);
    if (!current || compare(result.evaluation, current, input) < 0) {
      bestPerSite.set(candidate.siteId, result.evaluation);
    }
  });

  const ranked = [...bestPerSite.values()].sort((a, b) => compare(a, b, input)).slice(0, topK);
  return { ranked, rejected, evaluated: input.candidates.length };
}

export type SingleParkingResult = RankedGroup;

/** Plan with ONE parking for all stops (baseline B3). */
export function planSingleParking(
  input: PlanningInput,
  arrivalAt: Date,
  topK = 5,
  fee?: FeeFn,
): SingleParkingResult {
  return rankGroup(
    input,
    input.stops.map((_, i) => i),
    arrivalAt,
    topK,
    fee,
  );
}

/** Cheapest first; ties go to the shorter walk, then to the lower candidate id (deterministic). */
export function compare(a: Evaluation, b: Evaluation, input: PlanningInput): number {
  return (
    a.costUah - b.costUah ||
    a.walkMin - b.walkMin ||
    input.candidates[a.candidateIndex]!.id - input.candidates[b.candidateIndex]!.id
  );
}
