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
  /**
   * "One parking first": a plan with fewer parkings always wins, the cost decides only among plans
   * with the same number of parkings. Several parkings appear when no single place lets the driver
   * walk every leg within `maxWalkMin`. When false, plans are compared by cost alone.
   */
  preferFewerParkings: boolean;
}

export const DEFAULT_OPTIMIZER_CONFIG: OptimizerConfig = {
  searchMaxMin: 15,
  stayFactor: 1.1,
  unknownOccupancy: 0.5,
  searchExponent: 4,
  reparkMin: 8,
  transferEstimateMin: 10,
  preferFewerParkings: true,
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
  /**
   * The longest single walk the driver accepts, minutes: from the parking to a stop, from a stop to
   * the next stop of the same group, and back to the parking. Longer legs make a group impossible.
   */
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
  /** The longest walk between two neighbouring stops of the group, minutes (0 for one stop). */
  maxLegMin: number;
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

/** Used when a request has no holidays: one shared set, so the time cache below can be keyed by it. */
const NO_HOLIDAYS: ReadonlySet<string> = new Set();

interface TimeContext {
  hour: number;
  dayType: DayType;
}

const TIME_CACHE_LIMIT = 5000;
const timeCache = new WeakMap<ReadonlySet<string>, Map<number, TimeContext>>();

/**
 * Hour and day type (in Lviv time) of an instant. One group start is asked about once per
 * candidate (hundreds of times), and converting time zones is the expensive part, so the answer
 * is remembered per holiday set and instant. It never changes the result.
 */
function timeContextAt(at: Date, holidays: ReadonlySet<string>): TimeContext {
  let byInstant = timeCache.get(holidays);
  if (!byInstant) {
    byInstant = new Map();
    timeCache.set(holidays, byInstant);
  }
  const key = at.getTime();
  let context = byInstant.get(key);
  if (!context) {
    const time = kyivTime(at);
    context = { hour: time.hour, dayType: dayTypeFor(time, holidays) };
    if (byInstant.size >= TIME_CACHE_LIMIT) byInstant.clear();
    byInstant.set(key, context);
  }
  return context;
}

/** Occupancy (0..1) of a candidate at an instant, from its hourly profile. */
export function occupancyAt(
  candidate: Candidate,
  at: Date,
  holidays: ReadonlySet<string>,
  unknown: number,
): number {
  if (!candidate.occupancy) return unknown;
  const { hour, dayType } = timeContextAt(at, holidays);
  const value = candidate.occupancy[dayType]?.[hour];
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

  // Walk(p, G): parking -> first stop -> ... -> last stop -> parking. Every leg between two
  // neighbouring stops must be walkable too, otherwise one parking cannot serve the group.
  let walkMin = toStops[first]! + toStops[last]!;
  let maxLegMin = 0;
  for (let i = 0; i + 1 < group.length; i++) {
    const leg = input.walkBetweenStops[group[i]!]![group[i + 1]!]!;
    if (!Number.isFinite(leg)) return { ok: false, reason: "unreachable" };
    if (leg > input.maxWalkMin) return { ok: false, reason: "tooFar" };
    maxLegMin = Math.max(maxLegMin, leg);
    walkMin += leg;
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
    input.holidays ?? NO_HOLIDAYS,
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
      maxLegMin,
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
